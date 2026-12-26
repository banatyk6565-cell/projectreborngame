import importlib.util
import pathlib
import tempfile
import time
import unittest
p=pathlib.Path(__file__).resolve().parents[1]/'playerhub/bridge/playerhub_bridge.py'
spec=importlib.util.spec_from_file_location('bridge',p)
bridge=importlib.util.module_from_spec(spec);spec.loader.exec_module(bridge)
class BridgeTests(unittest.TestCase):
    def test_valid(self):
        raw='GRAYFALL-PLAYER-HUB-1\nFranek\tc-1\tŻaneta Test\tMechanik\t0\t50\t12.5\t84\tFitness=5,Strength=6\tABCD12345678\nEND\t1\n'.encode()
        r=bridge.parse_snapshot(raw,123)
        self.assertEqual(r['players'][0]['name'],'Żaneta Test')
        self.assertEqual(r['players'][0]['skills']['Strength'],6)
        self.assertEqual(r['players'][0]['hours'],12.5)
    def test_partial(self):
        for raw in [b'',b'GRAYFALL-PLAYER-HUB-1\nEND\t1\n',b'GRAYFALL-PLAYER-HUB-1\nwrong\nEND\t1\n']:
            with self.assertRaises(ValueError):bridge.parse_snapshot(raw,123)
    def test_empty(self):
        self.assertEqual(bridge.parse_snapshot(b'GRAYFALL-PLAYER-HUB-1\nEND\t0\n',123)['players'],[])
    def test_stale(self):
        import os
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/'report'
            p.write_bytes(b'GRAYFALL-PLAYER-HUB-1\nEND\t0\n');os.utime(p,(time.time()-901,time.time()-901))
            with self.assertRaises(ValueError):bridge.read_report(p)
    def test_rc3_embedded_timestamp_and_ftp_copy(self):
        import os
        with tempfile.TemporaryDirectory() as d:
            p=pathlib.Path(d)/'report'
            stamp=int(time.time()*1000)
            p.write_text(f'GRAYFALL-PLAYER-HUB-2\t{stamp}\nEND\t0\n')
            os.utime(p,(time.time()-99999,time.time()-99999))
            self.assertEqual(bridge.read_report(p)['capturedAt'],stamp)
            p.write_text(f'GRAYFALL-PLAYER-HUB-2\t{stamp-901000}\nEND\t0\n')
            with self.assertRaises(ValueError):bridge.read_report(p)
    def test_discovery(self):
        self.assertIn(pathlib.Path('/server-data/mod_storage/LakeIvySheriffTablet/Grayfall-PlayerHub-v3.txt'),list(bridge.candidate_reports()))
if __name__=='__main__': unittest.main()
