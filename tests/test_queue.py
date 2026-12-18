import asyncio
import json
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest

from PIL import Image

from openframe.catalog import entry, template
from openframe.server import Studio
from openframe.storage import Store


class QueueTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        root = Path(__file__).resolve().parent.parent / '.runtime' / 'tests'
        root.mkdir(parents=True, exist_ok=True)
        self.temporary = tempfile.TemporaryDirectory(dir=root)
        self.addCleanup(self.temporary.cleanup)
        self.studio = Studio()
        self.studio.store = Store(self.temporary.name)
        self.project = self.studio.store.create('Queue test')
        self.shot = self.studio.store.add_shot(self.project)
        graph = template(entry())
        self.nodes = {n['class_type']: {'input': {'required': {}}} for n in graph.values()}
        for kind, field in [('UNETLoader', 'unet_name'), ('CLIPLoader', 'clip_name'), ('VAELoader', 'vae_name')]:
            node = next(n for n in graph.values() if n['class_type'] == kind)
            self.nodes[kind] = {'input': {'required': {field: [[node['inputs'][field]]]}}}
        async def fetch_nodes():
            await asyncio.sleep(0)
            return self.nodes
        self.studio.nodes = fetch_nodes

    def request(self, data, project=None, shot=None, draft=None):
        async def body():
            return data
        return SimpleNamespace(match_info={'project': (project or self.project)['id'], 'shot': (shot or self.shot)['id'], 'draft': draft}, json=body)

    async def submit(self, project=None, shot=None, **changes):
        data = dict(title='Opening', prompt='A red boat', style='Cinematic', camera='Wide', ratio='16:9', steps=25, seed=123)
        response = await self.studio.generate(self.request({**data, **changes}, project, shot))
        return json.loads(response.body)

    def saved_shot(self):
        return self.studio.store.load(self.project['id'])['shots'][0]

    async def run_worker(self, provider):
        self.studio.provider = provider
        task = asyncio.create_task(self.studio.worker())
        try:
            await asyncio.wait_for(self.studio.queue.join(), timeout=5)
        finally:
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)


    async def test_concurrent_retries_return_original_batch_once(self):
        results = await asyncio.gather(self.submit(count=3, request_id='retry'), self.submit(count=3, request_id='retry'))
        self.assertEqual(self.studio.queue.qsize(), 3)
        self.assertEqual(len(self.saved_shot()['drafts']), 3)
        self.assertEqual([d['id'] for d in results[0]['drafts']], [d['id'] for d in results[1]['drafts']])
        async def unavailable():
            raise AssertionError('A recorded retry must not need ComfyUI online')
        self.studio.nodes = unavailable
        again = await self.submit(count=3, request_id='retry')
        self.assertEqual(again['id'], results[0]['id'])

    async def test_batches_capture_settings_and_increment_seed(self):
        batch = await self.submit(count=3, seed_mode='increment', request_id='first', f_stop='1.4', grade='Cool')
        await self.submit(request_id='next', prompt='A green boat', f_stop='16', grade='Warm', seed=77)
        drafts = self.saved_shot()['drafts']
        self.assertEqual([d['settings']['seed'] for d in drafts], [123, 124, 125, 77])
        self.assertTrue(all(d['settings']['prompt'] == 'A red boat' for d in drafts[:3]))
        self.assertTrue(all(d['settings']['f_stop'] == '1.4' for d in drafts[:3]))
        for d in batch['drafts']:
            graph = json.loads(self.studio.store.file(self.project['id'], d['workflow']).read_text())
            self.assertIn('Cool color grade', graph['452']['inputs']['prompt'])
            self.assertIn('f/1.4', graph['452']['inputs']['prompt'])
        self.assertEqual(drafts[-1]['settings']['prompt'], 'A green boat')


    async def test_cancel_waiting_item_is_idempotent_and_worker_skips_it(self):
        batch = await self.submit(count=3, seed_mode='increment')
        cancelled = batch['drafts'][1]
        request = self.request({}, draft=cancelled['id'])
        await self.studio.cancel_queued(request)
        await self.studio.cancel_queued(request)
        seen = []
        class Provider:
            async def generate(self, graph, target, update, existing_id=None):
                seen.append(graph['458']['inputs']['seed'])
                await update(job_id=f'job-{len(seen)}', status='running')
                Image.new('RGB', (10, 10), 'blue').save(target)
        await self.run_worker(Provider())
        self.assertEqual(seen, [123, 125])
        self.assertEqual([d['status'] for d in self.saved_shot()['drafts']], ['succeeded', 'cancelled', 'succeeded'])
        self.assertFalse(self.studio.queue_items())


    async def test_restart_restores_global_order_and_resumes_submitted_job_first(self):
        first = await self.submit(count=2)
        second_project = self.studio.store.create('Second project')
        second_shot = self.studio.store.add_shot(second_project)
        second = await self.submit(project=second_project, shot=second_shot)
        current = self.studio.store.load(second_project['id'])
        current['shots'][0]['drafts'][0].update(status='running', job_id='already-submitted')
        self.studio.store.save(current)
        restored = Studio()
        restored.store = self.studio.store
        restored.restore_queue()
        order = [restored.queue.get_nowait()[2] for _ in range(3)]
        self.assertEqual(order, [second['id'], *[d['id'] for d in first['drafts']]])
        self.assertEqual(len({i['id'] for i in restored.queue_items()}), 3)


if __name__ == '__main__':
    unittest.main()
