"""One CPU-only check for direct image upload and the real motion-reference graph."""
import io
from pathlib import Path
import tempfile
import unittest

from PIL import Image

from openframe import motion_reference, reference_uploads, video
from openframe.storage import Store


class Part:
    def __init__(self, name, filename, content):
        self.name, self.filename, self.content = name, filename, content

    async def read_chunk(self, size=8192):
        chunk, self.content = self.content[:size], self.content[size:]
        return chunk


class Upload:
    content_type = 'multipart/form-data'
    def __init__(self, project, shot, part):
        self.match_info = dict(project=project, shot=shot)
        self.part = part

    async def multipart(self):
        return self

    def __aiter__(self):
        return self

    async def __anext__(self):
        if self.part is None:
            raise StopAsyncIteration
        return await self.next()

    async def next(self):
        part, self.part = self.part, None
        return part


class MotionUploadTest(unittest.IsolatedAsyncioTestCase):
    async def test_uploads_keep_history_and_connect_motion_to_all_recipes(self):
        try:
            motion_reference.ffmpeg_path()
        except ValueError as error:
            self.skipTest(str(error))
        with tempfile.TemporaryDirectory() as directory:
            store = Store(Path(directory) / 'projects')
            project = store.create('Upload check')
            asset = store.add_shot(project)
            asset['mode'] = 'asset'
            store.save(project)
            image = io.BytesIO()
            Image.new('RGB', (64, 96), 'white').save(image, 'PNG')
            result = await reference_uploads.attach_image(Upload(project['id'], asset['id'], Part('image', 'reference.png', image.getvalue())), store)
            self.assertEqual(result['reference_images'][0]['reference_role'], 'reference')
            self.assertEqual(len(result['shots']), 1)
            shot = store.add_shot(result)
            shot.update(mode='video', prompt='A character turns left.')
            store.save(result)
            fixture = Path(directory) / 'motion.mp4'
            await motion_reference.run_ffmpeg('-f', 'lavfi', '-i', 'color=c=gray:s=128x72:r=24:d=2.3', '-an', '-c:v', 'libx264', '-threads', '1', '-y', fixture)
            uploaded = await motion_reference.attach(Upload(project['id'], shot['id'], Part('video', 'motion.mp4', fixture.read_bytes())), store)
            clip = uploaded['motion_references'][0]
            self.assertGreaterEqual(clip['duration'], 2)
            self.assertEqual(clip['fps'], 24)
            self.assertTrue(store.file(project['id'], clip['thumbnail']).is_file())
            for preset in ('original', 'vsa', 'fast-omni'):
                saved = video.settings(dict(prompt=shot['prompt'], video_preset=preset, motion_reference_id=clip['id']))
                saved['motion_reference'] = {**clip, 'comfy_image': 'DirectorsCut/motion.mp4'}
                graph, prompt = video.build_graph(saved, 'check')
                self.assertEqual(graph['136']['inputs']['ref_videos.ref_video_0'], ['dc_motion_frames', 0])
                self.assertEqual(graph['dc_motion_video']['inputs']['file'], 'DirectorsCut/motion.mp4')
                self.assertIn('<Video 1>', prompt)
                self.assertIn('do not transfer the source performer', prompt)
                self.assertNotIn('ref_video_audios.ref_video_audio_0', graph['136']['inputs'])
            self.assertEqual(len(uploaded['shots']), 2)


if __name__ == '__main__':
    unittest.main()
