"""Server-owned per-generation deadlines. No browser or GPU polling required."""
import asyncio
import json
import logging
import time
from contextlib import asynccontextmanager

from aiohttp import web

from .paths import DATA_ROOT
from .storage import write_json

LOG = logging.getLogger(__name__)
DEFAULT_MINUTES = 30
MAX_MINUTES = 180


def validate(data):
    if not isinstance(data, dict) or type(data.get('enabled')) is not bool:
        raise ValueError('Choose whether the generation failsafe is enabled.')
    minutes = data.get('minutes')
    if type(minutes) is not int or not 1 <= minutes <= MAX_MINUTES:
        raise ValueError(f'Choose a whole number of minutes from 1 to {MAX_MINUTES}.')
    return dict(enabled=data['enabled'], minutes=minutes)


class LimitReached(Exception):
    def __init__(self, job_id, minutes):
        super().__init__(f'Generation time limit reached ({minutes} min).')
        self.job_id = job_id
        self.minutes = minutes


class GenerationClock:
    def __init__(self, settings, draft):
        self.settings = settings
        self.job_id = draft.get('job_id')
        self.loop = asyncio.get_running_loop()
        self.deadline = asyncio.timeout(None)
        # Wall time is used only to recover an existing job after a server restart.
        saved = draft.get('generation_clock')
        resume = (self.job_id and isinstance(saved, dict) and saved.get('id') == self.job_id
                  and isinstance(saved.get('started'), (int, float)))
        self.started = saved.get('started') if resume else None
        elapsed = max(0, time.time() - self.started) if self.started else 0
        self.origin = self.loop.time() - elapsed
        self.waiting = False
        self.resuming_queue = bool(self.job_id and not self.started and draft.get('status') in ('queued', 'pending'))

    def schedule(self):
        if self.deadline.expired():
            return
        self.minutes = self.settings['minutes']
        self.deadline.reschedule(self.origin + 60 * self.minutes if self.settings['enabled'] else None)

    def observe(self, changes):
        job = changes.get('job_id', self.job_id)
        if job != self.job_id:
            # Each independently submitted Motion cut gets its own budget.
            self.job_id = job
            self.origin = self.loop.time()
            self.started = None
            self.waiting = False
            self.schedule()
            self.resuming_queue = False
        status = changes.get('status')
        if self.resuming_queue and status == 'running' and 'job_id' not in changes and not changes.get('sampling'):
            # The worker marks a restored item running before the first SDK poll.
            self.resuming_queue = False
            changes['status'] = status = 'queued'
        if status in ('queued', 'pending') and not self.started:
            # Confirmed upstream waiting does not spend the generation budget.
            # Still bound a connection that disappears while waiting.
            self.waiting = True
            self.origin = self.loop.time()
            self.schedule()
        elif job and not self.started and (status == 'running' or changes.get('sampling')):
            if self.waiting:
                self.origin = self.loop.time()
                self.schedule()
            self.started = time.time() - (self.loop.time() - self.origin)
            changes['generation_clock'] = dict(id=job, started=self.started)


class Failsafe:
    def __init__(self, path=None):
        self.path = path or DATA_ROOT / '.runtime' / 'generation-failsafe.json'
        self.settings = dict(enabled=True, minutes=DEFAULT_MINUTES)
        self.active = None
        try:
            self.settings = validate(json.loads(self.path.read_text('utf8')))
        except FileNotFoundError:
            pass
        except (ValueError, OSError):
            LOG.warning('Invalid generation failsafe settings. Using the default limit.')

    def save(self, data):
        value = validate(data)
        write_json(self.path, value)
        self.settings.update(value)
        if self.active:
            self.active.schedule()

    @asynccontextmanager
    async def watch(self, draft):
        clock = self.active = GenerationClock(self.settings, draft)
        try:
            async with clock.deadline:
                clock.schedule()
                yield clock
        except TimeoutError as exc:
            if not clock.deadline.expired():
                raise
            raise LimitReached(clock.job_id, clock.minutes) from exc
        finally:
            self.active = None


async def preferences(request):
    guard = request.app['studio'].failsafe
    if request.method == 'PUT':
        guard.save(await request.json())
    return web.json_response(guard.settings)
