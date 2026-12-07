// Membuat (atau mengatur ulang password) akun admin.
// Cara pakai: node buat-admin.js <username> <password> [email] [no_wa] [nama...]
const auth = require('./auth');
const db = require('./db');

(async () => {
    const [username, password, email, no_wa, ...namaBagian] = process.argv.slice(2);
    if (!username || !password) {
        console.log('Cara pakai: node buat-admin.js <username> <password> [email] [no_wa] [nama...]');
        process.exit(1);
    }
    if (password.length < 8) {
        console.log('Password minimal 8 karakter.');
        process.exit(1);
    }
    try {
        await auth.siapkanTabel();
        const hash = await auth.hashPassword(password);
        await db.query(
            'INSERT INTO users (username, email, no_wa, nama, password_hash, role) VALUES (?, ?, ?, ?, ?, ?) ' +
            'ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), email = COALESCE(VALUES(email), email), no_wa = COALESCE(VALUES(no_wa), no_wa)',
            [username, email || null, no_wa || null, namaBagian.join(' ') || 'Admin', hash, 'admin']
        );
        console.log('Akun siap dipakai.');
        console.log('Username : ' + username);
        if (email) console.log('Email    : ' + email);
        if (no_wa) console.log('No WA    : ' + no_wa);
        process.exit(0);
    } catch (err) {
        console.error('GAGAL membuat akun:', err.message);
        process.exit(1);
    }
})();
