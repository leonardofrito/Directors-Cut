"""Fast tests with isolated stores and no live ComfyUI or GPU."""
import asyncio
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer

from openframe.generation_failsafe import Failsafe, LimitReached, preferences
from openframe.provider import ComfyProvider
from openframe.server import Studio
from openframe.storage import Store


class FailsafeTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.guard = Failsafe(self.root / 'settings.json')

    async def test_default_and_persistence_independent_of_connection(self):
        app = web.Application()
        app['studio'] = self
        self.failsafe = self.guard
        app.router.add_get('/api/engine/failsafe', preferences)
        app.router.add_put('/api/engine/failsafe', preferences)
        async with TestClient(TestServer(app)) as client:
            route = '/api/engine/failsafe'
            self.assertEqual(await (await client.get(route)).json(), dict(enabled=True, minutes=30))
            for value in (dict(enabled=True, minutes=15), dict(enabled=False, minutes=45)):
                self.assertEqual(await (await client.put(route, json=value)).json(), value)
                self.assertEqual(Failsafe(self.guard.path).settings, value)
        for bad in (0, 181, -3, True, 1.5, '30', None):
            with self.assertRaises(ValueError):
                self.guard.save(dict(enabled=True, minutes=bad))
        with self.assertRaises(ValueError):
            self.guard.save(dict(enabled='false', minutes=30))
        self.assertEqual(Failsafe(self.guard.path).settings, dict(enabled=False, minutes=45))

    async def test_per_job_clock_excludes_queue_and_survives_reconnect(self):
        async with self.guard.watch({}) as clock:
            clock.observe(dict(job_id='part1', status='queued'))
            clock.origin -= 5000
            clock.observe(dict(status='running'))
            self.assertAlmostEqual(clock.deadline.when()-clock.loop.time(), 1800, delta=1)
            before = clock.deadline.when()
            clock.observe(dict(status='running', connection_retry=True))
            clock.observe(dict(status='running', job_id='part1', sampling=True))
            self.assertEqual(clock.deadline.when(), before)
            clock.origin -= 1200
            clock.observe(dict(job_id=None))
            clock.observe(dict(job_id='part2', status='running'))
            self.assertAlmostEqual(clock.deadline.when()-clock.loop.time(), 1800, delta=1)
            self.guard.save(dict(enabled=False, minutes=15))
            self.assertIsNone(clock.deadline.when())
            self.guard.save(dict(enabled=True, minutes=15))
            self.assertAlmostEqual(clock.deadline.when()-clock.loop.time(), 900, delta=1)

    async def test_restart_does_not_count_upstream_wait(self):
        draft = dict(job_id='waiting', status='queued')
        async with self.guard.watch(draft) as clock:
            initial = dict(status='running')
            clock.observe(initial)
            self.assertEqual(initial['status'], 'queued')
            clock.observe(dict(job_id='waiting', status='queued'))
            self.assertIsNone(clock.started)
            clock.origin -= 7200
            clock.observe(dict(status='running'))
            self.assertAlmostEqual(clock.deadline.when()-clock.loop.time(), 1800, delta=1)
            self.assertIsNotNone(clock.started)

    async def test_restart_resumes_elapsed_time_and_live_limit_change(self):
        draft = dict(job_id='resume', generation_clock=dict(id='resume', started=time.time()-950))
        with self.assertRaises(LimitReached) as caught:
            async with self.guard.watch(draft):
                self.guard.save(dict(enabled=True, minutes=15))
                await asyncio.sleep(0)
        self.assertEqual(caught.exception.job_id, 'resume')
        self.assertIsNone(self.guard.active)
        with self.assertRaisesRegex(TimeoutError, 'other timeout'):
            async with self.guard.watch({}):
                raise TimeoutError('other timeout')

    async def test_worker_cancels_only_hung_job_and_keeps_next_take(self):
        studio = Studio()
        studio.failsafe = self.guard
        studio.store = Store(self.root / 'projects')
        p = studio.store.create('Test')
        shot = studio.store.add_shot(p)
        self.guard.save(dict(enabled=True, minutes=15))
        for name in ('hung', 'next'):
            shot['drafts'].append(dict(id=name, file=name+'.mp4', workflow='graph.json',
                                       status='queued', settings={}, created_at='2000-01-01'))
            studio.queue.put_nowait((p['id'], shot['id'], name))
        studio.store.file(p['id'], 'graph.json').write_text('{}')
        studio.store.save(p)
        calls = []
        remaining = []

        async def generate(graph, target, update, existing_id):
            await update(job_id=target.stem, status='running')
            clock = self.guard.active
            remaining.append(clock.deadline.when()-clock.loop.time())
            if target.stem == 'hung':
                # Advance only the active generation past its budget.
                clock.origin -= 901
                clock.schedule()
                await update(status='running', connection_retry=True)
                await asyncio.Event().wait()
            else:
                target.write_bytes(b'finished')

        async def cancel(job_id):
            calls.append(job_id)

        from types import SimpleNamespace
        studio.provider = SimpleNamespace(generate=generate, cancel=cancel)
        task = asyncio.create_task(studio.worker())
        try:
            await asyncio.wait_for(studio.queue.join(), timeout=2)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        drafts = studio.store.load(p['id'])['shots'][0]['drafts']
        self.assertEqual(calls, ['hung'])
        self.assertEqual([d['status'] for d in drafts], ['cancelled', 'succeeded'])
        self.assertEqual(drafts[0]['timeout_minutes'], 15)
        self.assertTrue(all(899 < value <= 900 for value in remaining))
        self.assertFalse(studio.queue_items())

    async def test_direct_fallback_when_proxy_is_unavailable(self):
        requests = []
        jobs = [[1, 'mine'], [2, 'other']]

        async def queue(request):
            return web.json_response(dict(queue_running=jobs, queue_pending=[]))

        async def cancel(request):
            requests.append(request.match_info['job'])
            jobs.pop(0)
            return web.json_response({})

        engine = web.Application()
        engine.router.add_get('/queue', queue)
        engine.router.add_post('/api/jobs/{job}/cancel', cancel)
        provider = ComfyProvider.__new__(ComfyProvider)
        provider.cancel = AsyncMock(side_effect=ConnectionError('Proxy down'))
        async with TestServer(engine) as server:
            with patch.dict(os.environ, OPENFRAME_COMFY_URL=str(server.make_url('/')).rstrip('/')):
                await provider.cancel_expired('mine')
        self.assertEqual(requests, ['mine'])
        self.assertEqual(jobs, [[2,'other']])
