const express = require('express');
const { pool } = require('../db/pool');
const { isValidType, urlRequiredFor, isValidUrl } = require('../lib/taskTypes');

const router = express.Router();

const UNIQUE_VIOLATION = '23505';
const TASK_COLUMNS = 'id, type, title, description, url, config, required, active, position, created_at, updated_at';

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateTaskFields({ type, title, url, config }, { partial }) {
  if (!partial || type !== undefined) {
    if (!isValidType(type)) return 'Invalid task type';
  }
  if (!partial || title !== undefined) {
    if (typeof title !== 'string' || !title.trim()) return 'Title is required';
  }
  if (!partial || config !== undefined) {
    if (config !== undefined && config !== null && !isPlainObject(config)) return 'config must be a JSON object';
  }
  if (type !== undefined && urlRequiredFor(type)) {
    if (!partial || url !== undefined) {
      if (!isValidUrl(url)) return 'A valid http(s) URL is required for this task type';
    }
  }
  return null;
}

// Invariant: the wallet_submission task (if any) always holds the last position.
// Re-numbers positions 0..n-1 preserving everyone else's relative order.
async function normalizeWalletSubmissionLast(client) {
  const { rows } = await client.query('SELECT id, type FROM tasks ORDER BY position ASC, id ASC');
  const walletTask = rows.find((r) => r.type === 'wallet_submission');
  const ordered = walletTask
    ? [...rows.filter((r) => r.type !== 'wallet_submission'), walletTask]
    : rows;

  for (let position = 0; position < ordered.length; position += 1) {
    await client.query('UPDATE tasks SET position = $1 WHERE id = $2 AND position != $1', [
      position,
      ordered[position].id,
    ]);
  }
}

router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT ${TASK_COLUMNS} FROM tasks ORDER BY position ASC, id ASC`
    );
    res.json({ tasks: result.rows });
  } catch (err) {
    console.error('Failed to list tasks', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/', async (req, res) => {
  const { type, title, description, url, config, required } = req.body ?? {};
  const active = req.body?.active === true;

  const error = validateTaskFields({ type, title, url, config }, { partial: false });
  if (error) return res.status(400).json({ error });

  const finalUrl = urlRequiredFor(type) ? url.trim() : null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: maxRows } = await client.query('SELECT COALESCE(MAX(position), -1) AS max FROM tasks');
    const position = Number(maxRows[0].max) + 1;

    const result = await client.query(
      `INSERT INTO tasks (type, title, description, url, config, required, active, position)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
       RETURNING id`,
      [
        type,
        title.trim(),
        description ?? null,
        finalUrl,
        JSON.stringify(config ?? {}),
        required !== false,
        active,
        position,
      ]
    );
    const newId = result.rows[0].id;

    await normalizeWalletSubmissionLast(client);

    const { rows: finalRows } = await client.query(`SELECT ${TASK_COLUMNS} FROM tasks WHERE id = $1`, [newId]);

    await client.query('COMMIT');
    res.status(201).json({ ok: true, task: finalRows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === UNIQUE_VIOLATION) {
      return res.status(409).json({ error: 'A wallet submission task already exists' });
    }
    console.error('Failed to create task', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

router.patch('/:id', async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { rows: existingRows } = await client.query('SELECT * FROM tasks WHERE id = $1 FOR UPDATE', [id]);
    const existing = existingRows[0];
    if (!existing) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Task not found' });
    }

    const body = req.body ?? {};
    const nextType = body.type !== undefined ? body.type : existing.type;

    if (existing.type === 'wallet_submission') {
      if (body.type !== undefined && body.type !== 'wallet_submission') {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: "The wallet submission task's type cannot be changed" });
      }
      if (body.active === false) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'The wallet submission task cannot be disabled' });
      }
    }

    const error = validateTaskFields(
      { type: body.type !== undefined ? body.type : undefined, title: body.title, url: body.url, config: body.config },
      { partial: true }
    );
    if (error) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error });
    }

    const fields = [];
    const values = [];
    let i = 1;

    function set(column, value) {
      fields.push(`${column} = $${i}`);
      values.push(value);
      i += 1;
    }

    if (body.type !== undefined) set('type', body.type);
    if (body.title !== undefined) set('title', String(body.title).trim());
    if (body.description !== undefined) set('description', body.description);
    if (body.url !== undefined) {
      set('url', urlRequiredFor(nextType) ? String(body.url).trim() : null);
    } else if (body.type !== undefined && !urlRequiredFor(nextType)) {
      set('url', null);
    }
    if (body.config !== undefined) set('config', JSON.stringify(body.config ?? {}));
    if (body.required !== undefined) set('required', body.required === true);
    if (body.active !== undefined) set('active', body.active === true);

    if (fields.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No fields to update' });
    }

    set('updated_at', new Date());
    values.push(id);

    await client.query(`UPDATE tasks SET ${fields.join(', ')} WHERE id = $${i}`, values);

    await normalizeWalletSubmissionLast(client);

    const { rows: finalRows } = await client.query(`SELECT ${TASK_COLUMNS} FROM tasks WHERE id = $1`, [id]);

    await client.query('COMMIT');
    res.json({ ok: true, task: finalRows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === UNIQUE_VIOLATION) {
      return res.status(409).json({ error: 'A wallet submission task already exists' });
    }
    console.error('Failed to update task', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

router.delete('/:id', async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { rows: existingRows } = await client.query('SELECT type FROM tasks WHERE id = $1 FOR UPDATE', [id]);
    const existing = existingRows[0];
    if (!existing) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Task not found' });
    }

    if (existing.type === 'wallet_submission') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'The wallet submission task cannot be deleted' });
    }

    await client.query('DELETE FROM tasks WHERE id = $1', [id]);
    await normalizeWalletSubmissionLast(client);

    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Failed to delete task', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

router.post('/reorder', async (req, res) => {
  const order = req.body?.order;

  if (!Array.isArray(order) || order.length === 0 || !order.every((v) => typeof v === 'string' || typeof v === 'number')) {
    return res.status(400).json({ error: 'order must be a non-empty array of task ids' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { rows: allRows } = await client.query('SELECT id, type FROM tasks FOR UPDATE');
    const allIds = allRows.map((r) => String(r.id));
    const requestedIds = order.map(String);

    const sameSet =
      allIds.length === requestedIds.length && allIds.every((id) => requestedIds.includes(id));
    if (!sameSet) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'order must include exactly the current set of task ids' });
    }

    for (let position = 0; position < requestedIds.length; position += 1) {
      await client.query('UPDATE tasks SET position = $1, updated_at = NOW() WHERE id = $2', [
        position,
        requestedIds[position],
      ]);
    }

    await normalizeWalletSubmissionLast(client);

    const { rows } = await client.query(`SELECT ${TASK_COLUMNS} FROM tasks ORDER BY position ASC, id ASC`);

    await client.query('COMMIT');
    res.json({ ok: true, tasks: rows });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Failed to reorder tasks', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

module.exports = router;
