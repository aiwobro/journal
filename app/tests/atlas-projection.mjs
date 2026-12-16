// node --import tsx tests/atlas-projection.mjs — no Payload or on-disk database.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { mapTarget, snapshot } from '../src/atlasSnapshot.ts'

const sql = new DatabaseSync(':memory:')
const db = { drizzle: { $client: { execute: ({ sql: query, args }) => ({ rows: sql.prepare(query).all(...args) }) } } }
const place = id => ({ kind: 'places', id })
const trip = id => ({ kind: 'trips', id })
try {
  sql.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY);
    INSERT INTO users VALUES (1),(2);
    CREATE TABLE albums(id INTEGER PRIMARY KEY, owner_id INTEGER, visibility TEXT, _status TEXT);
    INSERT INTO albums VALUES (1,1,'public','published');
    CREATE TABLE payload_locked_documents_rels(id INTEGER PRIMARY KEY);`)
  sql.exec(readFileSync(new URL('../migrations/v6.4.sql', import.meta.url), 'utf8'))
  sql.exec(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<2001)
    INSERT INTO places(id,title,owner_id,_status,visibility,position,works)
    SELECT n,'P'||n,1,'published','public','{"mode":"text"}','[{"kind":"albums","id":1}]' FROM seq;
    INSERT INTO trips(id,title,owner_id,_status,visibility,stops)
    SELECT id,'T'||id,1,'published','public','[{"place":3},{"place":4},{"place":3}]' FROM places WHERE id<=1001;`)
  const all = await snapshot(db)
  assert.equal(all.places.size, 2000)
  assert.equal(all.trips.length, 1000)
  assert(all.places.get(2).image)
  const refs = [place(1), place(2), trip(1), trip(2)]
  const part = await snapshot(db, refs)
  assert.deepEqual([...part.places.keys()].sort(), [2,3,4])
  assert.deepEqual(part.trips.map(t => t.id), [2])
  assert(!part.places.get(2).image)
  for (const ref of refs) {
    assert.deepEqual(mapTarget(part, ref, 1), mapTarget(all, ref, 1))
    assert.equal(mapTarget(part, ref, 2), undefined)
  }
  const lone = await snapshot(db, [place(2)])
  assert.equal(lone.places.size, 1)
  assert.equal(lone.trips.length, 0)
  const revised = async () => mapTarget(await snapshot(db, [trip(2)]), trip(2), 1)
  sql.exec("UPDATE places SET updated_at='2020-01-01T00:00:00.000Z' WHERE id=4")
  const changed = await revised()
  assert(changed && changed.stamp !== mapTarget(part, trip(2), 1).stamp)
  sql.exec('UPDATE places SET owner_id=2 WHERE id=4')
  assert.equal(await revised(), undefined)
  sql.exec("UPDATE places SET owner_id=1,position='{\"mode\":\"hidden\"}' WHERE id=4")
  assert.equal(await revised(), undefined)
  console.log('PASS atlas projection: global bounds, ownership, complete stops, stamps and withdrawal')
} finally { sql.close() }
