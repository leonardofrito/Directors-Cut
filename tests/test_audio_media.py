"""One small CPU-only check of audio roles, picture preservation and restoration."""
import array
from pathlib import Path
import tempfile
import unittest
import wave

from openframe import audio_reference, video
from openframe.motion_reference import ffmpeg_path, run_ffmpeg
from openframe.storage import Store


class AudioMediaTest(unittest.IsolatedAsyncioTestCase):
    async def test_reference_graph_and_replace_restore_without_resampling_picture(self):
        try:
            ffmpeg_path()
        except ValueError as error:
            self.skipTest(str(error))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            store = Store(root / 'projects')
            project = store.create('Audio check')
            shot = store.add_shot(project)
            shot['mode'] = 'video'
            store.save(project)
            source = root / 'speech.wav'
            movie = root / 'take.mp4'
            await run_ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=880:duration=2', '-c:a', 'pcm_s16le', '-y', source)

            class Request:
                match_info = dict(project=project['id'], shot=shot['id'], kind='reference')
                name = 'audio'
                filename = 'speech.wav'
                content = source.read_bytes()

                async def multipart(self):
                    return self

                async def next(self):
                    return self

                async def read_chunk(self, size=8192):
                    chunk, self.content = self.content[:size], self.content[size:]
                    return chunk

            uploaded = await audio_reference.attach(Request(), store)
            clip = uploaded['audio_references'][0]
            self.assertEqual(len(clip['waveform']), 48)
            self.assertEqual(uploaded['shots'][0]['audio_reference_id'], clip['id'])
            self.assertFalse(uploaded['shots'][0].get('output_audio_id'))
            for preset in ('original', 'vsa', 'fast-omni'):
                settings = video.settings(dict(prompt='A person speaks.', audio_reference_id=clip['id'], output_audio_id=clip['id'], video_preset=preset))
                settings['audio_reference'] = {**clip, 'comfy_image': 'DirectorsCut/speech.wav'}
                graph, prompt = video.build_graph(settings, 'check')
                self.assertEqual(graph['136']['inputs']['ref_audios.ref_audio_0'], ['dc_speech_audio', 0])
                self.assertIn('<Audio 1>', prompt)
                self.assertNotIn('output_audio', graph)
            await run_ffmpeg('-f', 'lavfi', '-i', 'color=c=black:s=160x96:r=24:d=2', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=2', '-c:v', 'libx264', '-threads', '1', '-c:a', 'aac', '-shortest', '-y', movie)
            original = movie.read_bytes()
            picture_hash = await run_ffmpeg('-i', movie, '-map', '0:v:0', '-c', 'copy', '-f', 'hash', 'pipe:1')
            await audio_reference.replace_soundtrack(movie, store.file(project['id'], clip['file']))
            self.assertEqual(picture_hash, await run_ffmpeg('-i', movie, '-map', '0:v:0', '-c', 'copy', '-f', 'hash', 'pipe:1'))
            decoded = root / 'decoded.wav'
            await run_ffmpeg('-i', movie, '-t', '0.5', '-ac', '1', '-ar', '8000', '-c:a', 'pcm_s16le', '-y', decoded)
            with wave.open(str(decoded), 'rb') as audio:
                samples = array.array('h', audio.readframes(audio.getnframes()))
            crossings = sum(a < 0 <= b for a, b in zip(samples, samples[1:]))
            self.assertAlmostEqual(crossings / (len(samples)/8000), 880, delta=12)
            await audio_reference.restore_soundtrack(movie)
            self.assertEqual(movie.read_bytes(), original)


if __name__ == '__main__':
    unittest.main()
