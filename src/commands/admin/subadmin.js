const { writeJsonAtomic } = require('../../lib/json-store');
const fs = require('fs');
const path = require('path');

const SUBBOTS_FILE = path.join(process.env.HOME, 'subbots.json');

const OWNERS = ['75501934751805', '584164659101', '584162662671'];

function esOwner(jid) {
    if (!jid) return false;
    const num = jid.split('@')[0].split(':')[0];
    return OWNERS.includes(num);
}
function cargar() {
    try { return JSON.parse(fs.readFileSync(SUBBOTS_FILE, 'utf8')); }
    catch { return { activos: {}, clavesUsadas: [] }; }
}
function guardar(d) { writeJsonAtomic(SUBBOTS_FILE, d); }

module.exports = {
    name: 'subadmin',
    alias: ['gestionsub', 'subpanel'],
    category: 'owner',
    desc: 'Panel de sub-bots (solo owner)',
    async execute(sock, msg, args, { chatId }) {
        const sender = (msg.key.participant || msg.key.remoteJid || chatId);
        if (!esOwner(sender) && !msg.key.fromMe) {
            return await sock.sendMessage(chatId, { text: '🚫 Solo el owner.' });
        }

        const data = cargar();
        const activos = data.activos || {};
        const accion = (args[0] || '').toLowerCase();

        if (!accion || accion === 'list' || accion === 'listar') {
            const entradas = Object.entries(activos);
            const solicitudes = entradas.filter(([, info]) => info.estado === 'pendiente');
            const activosOk = entradas.filter(([, info]) => info.estado === 'activo');

            let texto = `🤖 *PANEL DE SUB-BOTS*\n👑 _Solo owner_\n\n📊 *Estadisticas:*\n├─ Solicitudes: *${solicitudes.length}*\n├─ Activos: *${activosOk.length}*\n└─ Limite: *50*\n\n`;

            if (solicitudes.length > 0) {
                texto += `⏳ *Pendientes:*\n`;
                for (const [num, info] of solicitudes) {
                    texto += `  ➺ \`${info.clave}\` → +${info.numero || num}\n`;
                }
                texto += `\n`;
            }

            if (activosOk.length > 0) {
                texto += `✅ *Activos:*\n`;
                for (const [num, info] of activosOk) {
                    texto += `  ➺ +${info.numero || num} (${info.estado})\n`;
                }
            }

            texto += `\n📌 *Comandos:*\n,subbot aprobar <clave>\n,subbot rechazar <clave>\n,subbot eliminar <numero>\n`;

            return await sock.sendMessage(chatId, { text: texto });
        }

        if (accion === 'aprobar') {
            const clave = args[1]?.toUpperCase();
            if (!clave) return await sock.sendMessage(chatId, { text: '⚠️ Uso: ,subadmin aprobar <clave>' });

            const idx = Object.keys(activos).find(k => activos[k]?.clave === clave);
            if (idx === undefined) return await sock.sendMessage(chatId, { text: `❌ No hay solicitud con clave ${clave}` });

            activos[idx].estado = 'activo';
            activos[idx].aprobado = new Date().toISOString();
            guardar(data);

            return await sock.sendMessage(chatId, {
                text: `✅ *SUB-BOT APROBADO*\n\n📱 +${activos[idx].numero || idx}\n🔑 ${clave}\n\n_Ahora ya puede activarse en el hosting._`
            });
        }

        if (accion === 'rechazar') {
            const clave = args[1]?.toUpperCase();
            if (!clave) return await sock.sendMessage(chatId, { text: '⚠️ Uso: ,subadmin rechazar <clave>' });

            const idx = Object.keys(activos).find(k => activos[k]?.clave === clave);
            if (idx === undefined) return await sock.sendMessage(chatId, { text: `✅ Solicitud ${clave} rechazada.` });

            activos[idx].estado = 'rechazado';
            guardar(data);

            return await sock.sendMessage(chatId, { text: `✅ Solicitud ${clave} rechazada.` });
        }

        if (accion === 'eliminar') {
            const numero = args[1]?.replace(/[^0-9]/g, '');
            if (!numero) return await sock.sendMessage(chatId, { text: '⚠️ Uso: ,subadmin eliminar <numero>' });

            const idx = Object.keys(activos).find(k => (activos[k]?.numero || k) === numero);
            if (idx === undefined) return await sock.sendMessage(chatId, { text: `❌ No existe sub-bot para +${numero}` });

            delete activos[idx];
            guardar(data);

            return await sock.sendMessage(chatId, { text: `✅ Sub-bot +${numero} eliminado.` });
        }

        await sock.sendMessage(chatId, {
            text: `⚠️ Acción no válida.\n\nUsa: ,subadmin\n,subadmin aprobar <clave>\n,subadmin rechazar <clave>\n,subadmin eliminar <numero>`
        });
    }
};
