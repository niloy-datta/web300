import io
import pathlib
import subprocess
import sys
import tarfile
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "lib" / "safe_vault_extract.py"


class SafeVaultExtractionTest(unittest.TestCase):
    def run_archive(self, entries):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            archive = root / "vault.tar"
            destination = root / "out"
            destination.mkdir()
            with tarfile.open(archive, "w") as tar:
                for name, kind, data in entries:
                    member = tarfile.TarInfo(name)
                    member.type = kind
                    if kind == tarfile.REGTYPE:
                        member.size = len(data)
                        tar.addfile(member, io.BytesIO(data))
                    else:
                        member.linkname = data.decode()
                        tar.addfile(member)
            result = subprocess.run([sys.executable, str(SCRIPT), str(archive), str(destination)], capture_output=True)
            contents = {p.relative_to(destination).as_posix(): p.read_bytes() for p in destination.rglob('*') if p.is_file()}
            return result.returncode, contents

    def test_extracts_regular_files(self):
        code, files = self.run_archive([('storage/doc/file.pdf', tarfile.REGTYPE, b'content')])
        self.assertEqual(code, 0)
        self.assertEqual(files, {'storage/doc/file.pdf': b'content'})

    def test_rejects_unsafe_members_and_duplicates(self):
        for entries in [
            [('storage/../../outside', tarfile.REGTYPE, b'bad')],
            [('/absolute', tarfile.REGTYPE, b'bad')],
            [('storage/link', tarfile.SYMTYPE, b'../../outside')],
            [('storage/link', tarfile.LNKTYPE, b'storage/other')],
            [('storage/a', tarfile.REGTYPE, b'one'), ('storage/a', tarfile.REGTYPE, b'two')],
            [('storage/a\\b', tarfile.REGTYPE, b'bad')],
        ]:
            with self.subTest(entries=entries):
                code, _ = self.run_archive(entries)
                self.assertNotEqual(code, 0)


if __name__ == '__main__':
    unittest.main()
