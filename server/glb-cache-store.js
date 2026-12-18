import fs from 'node:fs';
import path from 'node:path';
import { Storage } from '@google-cloud/storage';

// Where optimized GLBs are kept, in two layers:
// Keys are "<quality>/<model>-<url hash>-<source fingerprint>.glb".
//   1. local disk  data/glb-cache/<version>/<key>   fast; lost on redeploy. GLB_LOCAL_CACHE=0 turns it off
//                                                    (do that on Cloud Run, where local disk uses instance memory).
//   2. GCS bucket  gs://<GCS_GLB_BUCKET>/<version>/<key>   shared by every server instance; survives redeploys.
// Reads try local, then the bucket (and copy a bucket hit to local). Writes go to both. A bucket error is
// logged and treated as a miss, so the proxy keeps working (just slower) if the bucket is unreachable.

const WARN_EVERY_MS = 60_000;

// Keys may contain one folder level (e.g. "medium/TIMO-01-<hash>-<fp>.glb"), the same on disk and in the bucket.
function localLayer(dir) {
  const file = (key) => path.join(dir, ...key.split('/'));
  return {
    async get(key) {
      try { return await fs.promises.readFile(file(key)); } catch { return null; }
    },
    async has(key) { return fs.existsSync(file(key)); },
    async put(key, buf) {
      await fs.promises.mkdir(path.dirname(file(key)), { recursive: true });
      await fs.promises.writeFile(file(key), buf);
    },
    async list(prefix) {
      const slash = prefix.lastIndexOf('/');
      const folder = slash < 0 ? '' : prefix.slice(0, slash + 1);
      const start = prefix.slice(slash + 1);
      try {
        return (await fs.promises.readdir(path.join(dir, folder)))
          .filter((n) => n.startsWith(start))
          .map((n) => folder + n);
      } catch { return []; }
    },
    async remove(key) { await fs.promises.rm(file(key), { force: true }); },
  };
}

function bucketLayer(bucketName, version, env) {
  const projectId = (env.GCS_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT || '').trim() || undefined;
  const bucket = new Storage(projectId ? { projectId } : undefined).bucket(bucketName);
  const object = (key) => bucket.file(`${version}/${key}`);
  let lastWarn = 0;
  const warn = (what, err) => {
    if (Date.now() - lastWarn < WARN_EVERY_MS) return;
    lastWarn = Date.now();
    console.warn(`[glb-cache] bucket ${bucketName} ${what} failed: ${err?.message || err}`);
  };
  return {
    async get(key) {
      try { return (await object(key).download())[0]; } catch (err) {
        if (err?.code !== 404) warn('read', err);
        return null;
      }
    },
    async has(key) {
      try { return (await object(key).exists())[0]; } catch (err) { warn('exists', err); return false; }
    },
    async put(key, buf) {
      try {
        // ifGenerationMatch 0: only create. If another instance saved the same model first, keep theirs.
        await object(key).save(buf, { resumable: false, contentType: 'model/gltf-binary', preconditionOpts: { ifGenerationMatch: 0 } });
      } catch (err) {
        if (err?.code !== 412) warn('write', err);
      }
    },
    async list(prefix) {
      try {
        const [files] = await bucket.getFiles({ prefix: `${version}/${prefix}` });
        return files.map((f) => f.name.slice(version.length + 1));
      } catch (err) { warn('list', err); return []; }
    },
    async remove(key) {
      try { await object(key).delete({ ignoreNotFound: true }); } catch (err) { warn('delete', err); }
    },
  };
}

export function createGlbStore(root, version, env = {}) {
  const bucketName = (env.GCS_GLB_BUCKET || '').trim();
  const useLocal = !bucketName || !/^(0|false|no|off)$/i.test(env.GLB_LOCAL_CACHE || '');
  const local = useLocal ? localLayer(path.join(root, 'data', 'glb-cache', version)) : null;
  const remote = bucketName ? bucketLayer(bucketName, version, env) : null;
  const layers = [local, remote].filter(Boolean);

  return {
    where: [local && 'local disk', remote && `gs://${bucketName}`].filter(Boolean).join(' + '),

    // -> { buf, from: 'local' | 'bucket' } or null
    async get(key) {
      if (local) {
        const buf = await local.get(key);
        if (buf) return { buf, from: 'local' };
      }
      if (remote) {
        const buf = await remote.get(key);
        if (buf) {
          if (local) local.put(key, buf).catch(() => {});
          return { buf, from: 'bucket' };
        }
      }
      return null;
    },

    async has(key) {
      for (const layer of layers) if (await layer.has(key)) return true;
      return false;
    },

    async put(key, buf) {
      await Promise.all(layers.map((layer) => layer.put(key, buf).catch((err) => console.warn(`[glb-cache] save failed: ${err.message}`))));
    },

    // Keys starting with prefix, newest layer first, no duplicates.
    async list(prefix) {
      const all = await Promise.all(layers.map((layer) => layer.list(prefix)));
      return [...new Set(all.flat())];
    },

    // Deletes every key starting with prefix except keep: older optimized copies of a model that was re-uploaded.
    async removeOthers(prefix, keep) {
      await Promise.all(layers.map(async (layer) => {
        for (const key of await layer.list(prefix)) if (key !== keep) await layer.remove(key);
      }));
    },
  };
}
