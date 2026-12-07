// Manajemen user oleh admin: lihat, tambah, edit, hapus, reset password.
// Semua endpoint membutuhkan login (Bearer token) dengan role admin.
const crypto = require('crypto');
const { promisify } = require('util');
const db = require('./db');
const { hashPassword, wajibLogin } = require('./auth');

const httpError = (status, message) => Object.assign(new Error(message), { status });

function wajibAdmin(req, res, next) {
    if (req.user && req.user.role === 'admin') return next();
    return next(httpError(403, 'Hanya admin yang bisa mengakses fitur ini'));
}

function formatNoWa(no) {
    if (!no) return null;
    let n = String(no).replace(/\D/g, '');
    if (n.startsWith('0')) n = '62' + n.slice(1);
    if (!n.startsWith('62')) n = '62' + n;
    return n;
}

function pasangUsers(app) {
    // GET /api/users — daftar semua user
    app.get('/api/users', wajibLogin, wajibAdmin, async (req, res) => {
        const [rows] = await db.query(
            'SELECT id, username, email, no_wa, nama, role, created_at FROM users ORDER BY id ASC'
        );
        res.json(rows);
    });

    // GET /api/users/:id — detail satu user
    app.get('/api/users/:id', wajibLogin, wajibAdmin, async (req, res) => {
        const [rows] = await db.query(
            'SELECT id, username, email, no_wa, nama, role, created_at FROM users WHERE id = ?',
            [req.params.id]
        );
        if (!rows[0]) throw httpError(404, 'User tidak ditemukan');
        res.json(rows[0]);
    });

    // POST /api/users — tambah user baru
    app.post('/api/users', wajibLogin, wajibAdmin, async (req, res) => {
        const body = req.body || {};
        const username = String(body.username || '').trim();
        const password = String(body.password || '');
        const nama     = String(body.nama || '').trim() || username;
        const email    = body.email ? String(body.email).trim() : null;
        const no_wa    = body.no_wa  ? formatNoWa(body.no_wa)  : null;
        const role     = ['admin', 'kasir'].includes(body.role) ? body.role : 'kasir';

        if (!username) throw httpError(400, 'Username wajib diisi');
        if (!/^[a-zA-Z0-9_]{3,50}$/.test(username))
            throw httpError(400, 'Username hanya boleh huruf, angka, underscore, 3-50 karakter');
        if (password.length < 8) throw httpError(400, 'Password minimal 8 karakter');
        if (password.length > 128) throw httpError(400, 'Password maksimal 128 karakter');

        // Cek duplikat username / email / no_wa
        const [cek] = await db.query(
            'SELECT username, email, no_wa FROM users WHERE username = ? OR (email IS NOT NULL AND email = ?) OR (no_wa IS NOT NULL AND no_wa = ?)',
            [username, email || '', no_wa || '']
        );
        if (cek.length > 0) {
            const c = cek[0];
            if (c.username === username) throw httpError(409, 'Username sudah dipakai');
            if (email && c.email === email) throw httpError(409, 'Email sudah dipakai akun lain');
            if (no_wa && c.no_wa === no_wa) throw httpError(409, 'Nomor WhatsApp sudah dipakai akun lain');
        }

        const hash = await hashPassword(password);
        const [result] = await db.query(
            'INSERT INTO users (username, email, no_wa, nama, password_hash, role) VALUES (?, ?, ?, ?, ?, ?)',
            [username, email, no_wa, nama, hash, role]
        );
        res.status(201).json({ message: 'User berhasil ditambahkan', id: result.insertId });
    });

    // PUT /api/users/:id — edit data user (kecuali password)
    app.put('/api/users/:id', wajibLogin, wajibAdmin, async (req, res) => {
        const { id } = req.params;
        const [rows] = await db.query('SELECT * FROM users WHERE id = ?', [id]);
        if (!rows[0]) throw httpError(404, 'User tidak ditemukan');
        const lama = rows[0];

        const body    = req.body || {};
        const username = body.username !== undefined ? String(body.username).trim() : lama.username;
        const nama     = body.nama     !== undefined ? String(body.nama).trim()     : lama.nama;
        const email    = body.email    !== undefined ? (body.email ? String(body.email).trim() : null) : lama.email;
        const no_wa    = body.no_wa    !== undefined ? (body.no_wa  ? formatNoWa(body.no_wa)   : null) : lama.no_wa;
        const role     = body.role     !== undefined && ['admin', 'kasir'].includes(body.role) ? body.role : lama.role;

        if (!username) throw httpError(400, 'Username tidak boleh kosong');
        if (!/^[a-zA-Z0-9_]{3,50}$/.test(username))
            throw httpError(400, 'Username hanya boleh huruf, angka, underscore, 3-50 karakter');

        // Cek duplikat (kecuali user itu sendiri)
        const [cek] = await db.query(
            'SELECT id, username, email, no_wa FROM users WHERE id != ? AND (username = ? OR (email IS NOT NULL AND email = ?) OR (no_wa IS NOT NULL AND no_wa = ?))',
            [id, username, email || '', no_wa || '']
        );
        if (cek.length > 0) {
            const c = cek[0];
            if (c.username === username) throw httpError(409, 'Username sudah dipakai');
            if (email && c.email === email) throw httpError(409, 'Email sudah dipakai akun lain');
            if (no_wa && c.no_wa === no_wa) throw httpError(409, 'Nomor WhatsApp sudah dipakai akun lain');
        }

        await db.query(
            'UPDATE users SET username = ?, email = ?, no_wa = ?, nama = ?, role = ? WHERE id = ?',
            [username, email, no_wa, nama, role, id]
        );
        res.json({ message: 'User berhasil diperbarui' });
    });

    // PUT /api/users/:id/password — reset password user oleh admin
    app.put('/api/users/:id/password', wajibLogin, wajibAdmin, async (req, res) => {
        const { id } = req.params;
        const [rows] = await db.query('SELECT id FROM users WHERE id = ?', [id]);
        if (!rows[0]) throw httpError(404, 'User tidak ditemukan');

        const password_baru = String(req.body.password_baru || '');
        if (password_baru.length < 8) throw httpError(400, 'Password baru minimal 8 karakter');
        if (password_baru.length > 128) throw httpError(400, 'Password baru maksimal 128 karakter');

        const hash = await hashPassword(password_baru);
        await db.query(
            'UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_expires = NULL, reset_percobaan = 0 WHERE id = ?',
            [hash, id]
        );
        res.json({ message: 'Password user berhasil direset' });
    });

    // DELETE /api/users/:id — hapus user (tidak bisa hapus diri sendiri)
    app.delete('/api/users/:id', wajibLogin, wajibAdmin, async (req, res) => {
        const { id } = req.params;
        if (Number(id) === req.user.id) throw httpError(400, 'Tidak bisa menghapus akun sendiri');

        const [rows] = await db.query('SELECT id, username FROM users WHERE id = ?', [id]);
        if (!rows[0]) throw httpError(404, 'User tidak ditemukan');

        await db.query('DELETE FROM users WHERE id = ?', [id]);
        res.json({ message: 'User "' + rows[0].username + '" berhasil dihapus' });
    });
}

module.exports = pasangUsers;
