import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from openframe.assets import add_asset, fork_asset_study, sync_asset_studies
from openframe import assets, reference_uploads
from openframe.loras import for_inputs, validate_loras
from openframe.storage import Store
from openframe.studio_library import catalog, organize
from openframe.video import reference_prompt


class StudioLibraryTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.store = Store(Path(temp.name))
        self.project = self.store.create('Wardrobe')

    def test_independent_variant_and_nested_folders(self):
        store, project = self.store, self.project
        content = (Path(__file__).resolve().parents[1] / 'web/assets/studio/portrait.jpg').read_bytes()
        original = add_asset(store, project, content, 'Red')
        sync_asset_studies(store, project)
        study = store.shot(project, original['source_shot_id'])
        take = study['drafts'][0]
        self.assertEqual(take['id'], original['source_draft_id'])
        study['drafts'].append(dict(take, id='other', number=2))
        variant = add_asset(store, project, content, 'Green')
        fork = fork_asset_study(store, project, study, variant, take, single=True)
        sync_asset_studies(store, project)
        self.assertEqual(fork['origin'], dict(shot_id=study['id'], draft_id=take['id']))
        self.assertEqual(len(fork['drafts']), 1)
        self.assertNotEqual(variant['handle'], original['handle'])
        self.assertNotEqual(variant['file'], original['file'])
        self.assertEqual(fork['drafts'][0]['file'], variant['file'])
        self.assertNotEqual(variant['source_draft_id'], take['id'])
        items = catalog(store)['items']
        self.assertEqual(len(items), 3)
        key = next(i['key'] for i in items if i['sid'] == fork['id'])
        parent = organize(store, dict(action='create', name='Cast', project=project['id']))['folders'][0]['id']
        child = organize(store, dict(action='create', name='Looks', folder=parent))['folders'][-1]
        self.assertEqual(child['project'], project['id'])
        organize(store, dict(action='move', keys=[key], folder=child['id']))
        organize(store, dict(action='rename', folder=child['id'], name='Christmas'))
        self.assertEqual(organize(store)['places'][key], child['id'])
        self.assertEqual(organize(store)['folders'][-1]['name'], 'Christmas')
        organize(store, dict(action='remove', folder=child['id']))
        self.assertEqual(organize(store)['places'][key], parent)
        organize(store, dict(action='remove', folder=parent))
        self.assertEqual(organize(store)['places'], {})
        for asset in (original, variant):
            self.assertTrue(store.file(project['id'], asset['file']).is_file())

    def test_uploaded_mentions_follow_attached_images_only(self):
        project = self.project
        project['reference_images'] = [dict(id='one', handle='ref1', kind='prop'),
                                       dict(id='two', handle='ref2', kind='prop')]
        data = dict(prompt='@ref1 and @ref2', upload_reference_ids=['two', 'one'])
        refs = assets.resolve_references(project, data)
        self.assertEqual(refs, [])
        refs += reference_uploads.resolve(project, data)
        prompt = assets.reference_prompt(data['prompt'], refs, 'qwen21')
        self.assertIn('<image2> and <image1>', prompt)
        data['upload_reference_ids'].remove('two')
        with self.assertRaisesRegex(ValueError, '@ref2'):
            assets.resolve_references(project, data)
        content = (Path(__file__).resolve().parents[1] / 'web/assets/studio/prop.jpg').read_bytes()
        photo = add_asset(self.store, project, content, 'ref1')
        self.assertNotEqual(photo['handle'], 'ref1')

    def test_media_inputs_and_video_soundtrack(self):
        self.project.update(swap_sources=[dict(id='clip', file='clip.mp4')],
                            audio_media=[dict(id='dub', video=True, original='source.mp4', file='track.wav')],
                            audio_references=[dict(id='voice', file='voice.wav')])
        self.store.save(self.project)
        items = {i['did']: i for i in catalog(self.store)['items']}
        self.assertEqual(items['clip']['kind'], 'motion')
        self.assertEqual(items['dub']['audio'], 'track.wav')
        self.assertEqual(items['dub']['file'], 'source.mp4')
        self.assertEqual(items['voice']['media'], 'audio')

    def test_lora_scope_and_h3_bindings(self):
        rows = validate_loras([dict(name=s, scope=s) for s in ('always', 'text', 'reference', 'edit')])
        for refs, edit, context in (([], False, 'text'), (['image'], False, 'reference'), (['image'], True, 'edit')):
            self.assertEqual([r['name'] for r in for_inputs(rows, refs, edit)], ['always', context])
        with self.assertRaises(ValueError):
            validate_loras([dict(name='unknown', scope='bad')])
        refs = [dict(handle=s, kind='character') for s in ('red', 'green')]
        prompt = reference_prompt('@green then @red with @video1 @audio1', refs,
                                  dict(motion_reference_id='v', audio_reference_id='a'))
        self.assertIn('<Picture 2> then <Picture 1> with <Video 1> <Audio 1>', prompt)
