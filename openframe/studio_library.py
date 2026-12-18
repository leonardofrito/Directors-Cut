"""Local cross-project catalog. A folder holds links, never moves generation files."""
import asyncio
import json
import uuid

from aiohttp import web

from .storage import write_json


def catalog(store):
    items, projects = [], []
    for p in store.list():
        pid = p['id']
        workspace = p.get('system_workspace')
        if not workspace:
            projects.append(dict(id=pid, name=p['name']))
        for collection, kind, media in (
            ('audio_media', 'audio', 'audio'), ('audio_references', 'audio', 'audio'),
            ('swap_sources', 'motion', 'video'), ('motion_references', 'video', 'video'),
            ('reference_images', 'asset', 'image'),
        ):
            for ref in p.get(collection, []):
                if not ref.get('file') or ref.get('take_id'):
                    continue
                original = ref.get('original', '')
                use_video = collection == 'audio_media' and ref.get('video') and original.endswith('.mp4')
                items.append(dict(key=f"{pid}/{collection}/{ref['id']}", pid=pid, sid=collection,
                                  did=ref['id'], kind=kind, media='video' if use_video else media,
                                  title=ref.get('name') or 'Reference', project=p['name'],
                                  file=original if use_video else ref['file'], source=collection,
                                  role=ref.get('kind'), audio=ref['file'] if use_video else None,
                                  date=ref.get('created_at') or p['created_at']))
        for shot in p['shots']:
            mode = shot.get('mode')
            app = workspace or shot.get('studio_app')
            if app == 'audio-studio':
                kind = 'audio'
            elif app == 'second-take':
                kind = 'motion'
            elif mode in ('asset', 'video'):
                kind = mode
            else:
                continue
            for d in shot.get('drafts', []):
                if d.get('deleted_at') or d.get('status') != 'succeeded' or not d.get('file'):
                    continue
                s = d.get('settings') or {}
                title = s.get('title') if kind == 'audio' else shot.get('title')
                items.append(dict(key=f"{pid}/{shot['id']}/{d['id']}", pid=pid, sid=shot['id'],
                                  did=d['id'], kind=kind, media=d.get('media_type') or
                                  ('image' if kind == 'asset' else 'video'),
                                  title=title or p['name'], number=d.get('number', 1),
                                  category=shot.get('asset_kind', ''), file=d['file'],
                                  audio=d.get('audio_file'), project=p['name'],
                                  date=d.get('created_at') or shot.get('created_at') or p['created_at'],
                                  prompt=s.get('prompt') or s.get('text') or s.get('instruct') or ''))
    items.sort(key=lambda item: item['date'], reverse=True)
    return dict(items=items, projects=projects)


def organize(store, data=None):
    path = store.root / '.studio-library.json'
    state = json.loads(path.read_text('utf8')) if path.exists() else dict(folders=[], places={})
    if data is None:
        return state
    folders, places = state['folders'], state['places']
    by_id = {f['id']: f for f in folders}
    target = data.get('folder', '')
    if target and target not in by_id:
        raise ValueError('Folder no longer exists.')
    action = data.get('action')
    if action in ('create', 'rename'):
        name = str(data.get('name') or '').strip()
        if not 1 <= len(name) <= 80:
            raise ValueError('Use a folder name of 1 to 80 characters.')
        if action == 'create':
            parent = by_id.get(target)
            pid = parent['project'] if parent else data.get('project', '')
            if pid and store.load(pid).get('system_workspace'):
                raise ValueError('Choose a regular project.')
            folders.append(dict(id=uuid.uuid4().hex, parent=target, name=name, project=pid))
        elif target:
            by_id[target]['name'] = name
    elif action == 'remove' and target:
        parent = by_id[target]['parent']
        for f in folders:
            if f['parent'] == target:
                f['parent'] = parent
        for key in list(places):
            if places[key] == target:
                if parent:
                    places[key] = parent
                else:
                    del places[key]
        folders.remove(by_id[target])
    elif action == 'move':
        keys = data.get('keys')
        if not isinstance(keys, list) or not keys:
            raise ValueError('Select media to move.')
        for key in keys:
            if not isinstance(key, str) or len(key) > 240 or key.count('/') != 2:
                raise ValueError('Invalid media key.')
            if target:
                places[key] = target
            else:
                places.pop(key, None)
    else:
        raise ValueError('Unknown folder operation.')
    write_json(path, state)
    return state


async def library(request):
    store = request.app['studio'].store
    if request.method == 'POST':
        # Reload after reading the request. No await between read and atomic write.
        return web.json_response(organize(store, await request.json()))
    result = await asyncio.to_thread(catalog, store)
    return web.json_response({**result, **organize(store)})
