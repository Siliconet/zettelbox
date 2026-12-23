import io
import os
import tempfile
import unittest
import zipfile
from fastapi.testclient import TestClient

# Point backend to an isolated temp directory before importing app
_tmp = tempfile.TemporaryDirectory()
os.environ["ZETTEL_DATA_DIR"] = _tmp.name
os.environ["ZETTEL_ACCESS_TOKEN"] = "test-secret-token"

from app.main import app  # noqa: E402

AUTH = {"Authorization": "Bearer test-secret-token"}

class ZettelBoxBackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)
        cls.client.__enter__()

    @classmethod
    def tearDownClass(cls):
        cls.client.__exit__(None, None, None)
        _tmp.cleanup()

    def test_01_health_and_auth(self):
        r = self.client.get("/api/health")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["status"], "ok")

        r_unauth = self.client.get("/api/sync/pull")
        self.assertEqual(r_unauth.status_code, 401)

    def test_02_sync_push_pull_and_conflict(self):
        now = "2026-12-22T12:00:00Z"
        # Device A creates category & card
        push_a = self.client.post("/api/sync/push", headers=AUTH, json={
            "client_id": "device-a",
            "changes": [
                {
                    "table": "categories",
                    "id": "cat-1",
                    "base_version": 0,
                    "data": {
                        "code": "21", "name": "风险", "description": "风险笔记",
                        "sort_order": 0, "created_at": now, "updated_at": now, "deleted_at": None
                    }
                },
                {
                    "table": "cards",
                    "id": "card-1",
                    "base_version": 0,
                    "data": {
                        "category_id": "cat-1", "parent_id": None, "zettel_id": "21/1",
                        "title": "风险与危险", "content": "初稿内容",
                        "created_at": now, "updated_at": now, "deleted_at": None
                    }
                }
            ]
        })
        self.assertEqual(push_a.status_code, 200)
        body = push_a.json()
        self.assertEqual(len(body["accepted"]), 2)
        self.assertEqual(len(body["conflicts"]), 0)

        # Device B pulls changes
        pull_b = self.client.get("/api/sync/pull?since_seq=0", headers=AUTH)
        self.assertEqual(pull_b.status_code, 200)
        self.assertEqual(len(pull_b.json()["changes"]["cards"]), 1)

        # Device A updates card-1 (base_version 1 -> 2)
        push_a2 = self.client.post("/api/sync/push", headers=AUTH, json={
            "client_id": "device-a",
            "changes": [{
                "table": "cards", "id": "card-1", "base_version": 1,
                "data": {
                    "category_id": "cat-1", "parent_id": None, "zettel_id": "21/1",
                    "title": "风险与危险", "content": "设备A更新后的内容",
                    "created_at": now, "updated_at": now, "deleted_at": None
                }
            }]
        })
        self.assertEqual(len(push_a2.json()["accepted"]), 1)

        # Device B tries to update stale base_version 1 -> triggers conflict!
        push_b_stale = self.client.post("/api/sync/push", headers=AUTH, json={
            "client_id": "device-b",
            "changes": [{
                "table": "cards", "id": "card-1", "base_version": 1,
                "data": {
                    "category_id": "cat-1", "parent_id": None, "zettel_id": "21/1",
                    "title": "风险与危险", "content": "设备B的离线冲突内容",
                    "created_at": now, "updated_at": now, "deleted_at": None
                }
            }]
        })
        res = push_b_stale.json()
        self.assertEqual(len(res["accepted"]), 0)
        self.assertEqual(len(res["conflicts"]), 1)
        self.assertEqual(res["conflicts"][0]["server_record"]["content"], "设备A更新后的内容")

    def test_03_interleaved_push_does_not_skip_other_device(self):
        now = "2026-12-23T08:00:00Z"
        # Device A pulls current cursor
        a_pull_1 = self.client.get("/api/sync/pull?since_seq=0", headers=AUTH).json()
        a_cursor = a_pull_1["latest_seq"]

        # Device B pushes a brand new card (gets a_cursor + 1)
        b_push = self.client.post("/api/sync/push", headers=AUTH, json={
            "client_id": "device-b",
            "changes": [{
                "table": "cards", "id": "card-from-b", "base_version": 0,
                "data": {
                    "category_id": "cat-1", "parent_id": None, "zettel_id": "21/2",
                    "title": "来自设备B的卡片", "content": "B内容",
                    "created_at": now, "updated_at": now, "deleted_at": None
                }
            }]
        }).json()
        self.assertEqual(len(b_push["accepted"]), 1)

        # Device A pushes its own card (gets a_cursor + 2)
        a_push = self.client.post("/api/sync/push", headers=AUTH, json={
            "client_id": "device-a",
            "changes": [{
                "table": "cards", "id": "card-from-a", "base_version": 0,
                "data": {
                    "category_id": "cat-1", "parent_id": None, "zettel_id": "21/3",
                    "title": "来自设备A的卡片", "content": "A内容",
                    "created_at": now, "updated_at": now, "deleted_at": None
                }
            }]
        }).json()
        self.assertEqual(len(a_push["accepted"]), 1)

        # Because Device A does NOT advance its cursor from push_a.server_seq,
        # its next pull from a_cursor MUST receive card-from-b!
        a_pull_2 = self.client.get(f"/api/sync/pull?since_seq={a_cursor}", headers=AUTH).json()
        pulled_ids = {c["id"] for c in a_pull_2["changes"]["cards"]}
        self.assertIn("card-from-b", pulled_ids)

    def test_04_attachment_upload_download_and_archive_roundtrip(self):
        # Minimal valid 1x1 PNG bytes
        png_bytes = bytes.fromhex(
            "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
            "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
        )
        up = self.client.post(
            "/api/attachments/att-1",
            headers=AUTH,
            files={"file": ("sample.png", png_bytes, "image/png")},
            data={"width": "1", "height": "1"},
        )
        self.assertEqual(up.status_code, 200)

        dl = self.client.get("/api/attachments/att-1", headers=AUTH)
        self.assertEqual(dl.status_code, 200)
        self.assertEqual(dl.content, png_bytes)

        # Export full ZIP archive
        exp = self.client.get("/api/archive/export", headers=AUTH)
        self.assertEqual(exp.status_code, 200)
        zf = zipfile.ZipFile(io.BytesIO(exp.content))
        names = zf.namelist()
        self.assertIn("manifest.json", names)
        self.assertIn("data.json", names)
        self.assertIn("assets/att-1.png", names)
        self.assertTrue(any(n.startswith("markdown/") and n.endswith(".md") for n in names))

        # Re-import ZIP in replace mode
        imp = self.client.post(
            "/api/archive/import?mode=replace",
            headers=AUTH,
            files={"file": ("backup.zip", exp.content, "application/zip")},
        )
        self.assertEqual(imp.status_code, 200)
        self.assertGreaterEqual(imp.json()["imported"]["cards"], 1)
        self.assertEqual(imp.json()["imported"]["attachments"], 1)

if __name__ == "__main__":
    unittest.main()
