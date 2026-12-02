const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const WebP = require('node-webpmux');
const { prepareWAMessageMedia, generateWAMessageFromContent } = require('@itsliaaa/baileys');

const PACK_FILE = path.join(process.env.HOME, 'packname.json');

function cargarPack() {
    try {
        const data = JSON.parse(fs.readFileSync(PACK_FILE, 'utf8'));
        return {
            nombre: data?.nombre || 'DARHEART',
            autor: data?.autor || 'JANNDEL'
        };
    } catch {
        return { nombre: 'DARHEART', autor: 'JANNDEL' };
    }
}

async function addMetadata(webpPath, packName, author) {
    try {
        const img = new WebP.Image();
        await img.load(webpPath);

        const json = {
            "sticker-pack-id": "com.darheart.stickers",
            "sticker-pack-name": packName,
            "sticker-pack-publisher": author,
            "emojis": ["🤖", "🏴‍☠️"]
        };

        const exifAttr = Buffer.from([
            0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
            0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00
        ]);

        const jsonBuffer = Buffer.from(JSON.stringify(json), 'utf8');
        const exif = Buffer.concat([exifAttr, jsonBuffer]);
        exif.writeUIntLE(jsonBuffer.length, 14, 4);

        img.exif = exif;
        await img.save(webpPath);
        return true;
    } catch (e) {
        console.error('Error añadiendo metadata:', e.message);
        return false;
    }
}

function ejecutar(cmd, timeout = 120000) {
    return new Promise((resolve, reject) => {
        exec(cmd, { timeout, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) => {
            if (error) {
                console.error('FFmpeg error:', String(stderr || error.message).slice(-500));
                reject(error);
            } else {
                resolve();
            }
        });
    });
}

async function enviarStickerConAudio(sock, chatId, stickerBuffer, audioBuffer, replyOpts) {
    const opts = {
        upload: sock.waUploadToServer,
        logger: sock.logger,
        mediaUploadTimeoutMs: 300000
    };

    const { stickerMessage } = await prepareWAMessageMedia({ sticker: stickerBuffer }, opts);
    const { audioMessage } = await prepareWAMessageMedia({
        audio: audioBuffer,
        mimetype: 'audio/ogg; codecs=opus',
        ptt: false
    }, opts);

    stickerMessage.audioMessage = audioMessage;

    const fullMsg = generateWAMessageFromContent(chatId, { stickerMessage }, {
        userJid: sock.user?.id,
        quoted: replyOpts?.quoted
    });

    await sock.relayMessage(chatId, fullMsg.message, { messageId: fullMsg.key.id, ...replyOpts });
    return fullMsg;
}

module.exports = {
    name: 'sticker',
    alias: ['s', 'stiker'],
    desc: 'Crea sticker (respondiendo a imagen, video o sticker; videos con audio).',
    timeout: 1800000,
    async execute(sock, msg, args, { chatId, downloadMediaMessage }) {
        const ctx = msg.message?.extendedTextMessage?.contextInfo;
        const quoted = ctx?.quotedMessage;
        const propio = msg.message?.imageMessage || msg.message?.videoMessage || msg.message?.stickerMessage;
        const media = quoted || (propio ? msg.message : null);
        const tipo = media?.stickerMessage ? 'sticker'
            : media?.imageMessage ? 'image'
            : media?.videoMessage ? 'video'
            : media?.audioMessage ? 'audio'
            : null;

        if (!tipo) {
            return await sock.sendMessage(chatId, {
                text: '⚠️ Responde a una imagen, video o sticker con el comando.'
            });
        }

        const tmpDir = os.tmpdir();
        const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const inputPath = path.join(tmpDir, `in_${stamp}`);
        const outputPath = path.join(tmpDir, `out_${stamp}.webp`);
        const audioPath = path.join(tmpDir, `audio_${stamp}.ogg`);
        const packData = cargarPack();
        const replyOpts = ctx?.stanzaId
            ? { quoted: { key: { remoteJid: chatId, fromMe: false, id: ctx.stanzaId, participant: ctx.participant || msg.key.participant }, message: quoted } }
            : {};

        try {
            const key = ctx?.stanzaId ? { ...msg.key, id: ctx.stanzaId } : msg.key;
            if (ctx?.participant) key.participant = ctx.participant;

            const buffer = await downloadMediaMessage(
                { message: media, key },
                'buffer',
                {},
                { logger: sock.logger, reuploadRequest: sock.updateMediaMessage }
            );
            if (buffer.length > 15 * 1024 * 1024) {
                return await sock.sendMessage(chatId, { text: `⚠️ El archivo supera el límite de 15 MB para ahorrar datos del servidor.` });
            }

            if (tipo === 'sticker') {
                fs.writeFileSync(outputPath, buffer);
                await addMetadata(outputPath, packData.nombre, packData.autor);
                const stickerBuffer = fs.readFileSync(outputPath);
                await sock.sendMessage(chatId, { sticker: stickerBuffer }, replyOpts);
                console.log('✅ Sticker enviado con firma');
                return;
            }

            fs.writeFileSync(inputPath, buffer);

            const filtro = `scale=512:512:force_original_aspect_ratio=increase,` +
                           `crop=512:512,setsar=1,format=yuva420p`;
            const filtroAnimado = `scale=512:512:force_original_aspect_ratio=increase,` +
                           `crop=512:512,setsar=1`;

            if (tipo === 'video') {
                console.log(`🎨 Creando sticker animado con audio (pack: ${packData.nombre} | ${packData.autor})...`);
                const intentos = [
                    { t: 6, fps: 12, q: 60 },
                    { t: 6, fps: 10, q: 40 },
                    { t: 5, fps: 10, q: 35 }
                ];
                const LIMITE = 480 * 1024;
                let duracion = intentos[0].t;
                let tamano = 0;
                for (const it of intentos) {
                    await ejecutar(
                        `ffmpeg -i "${inputPath}" -t ${it.t} ` +
                        `-vf "${filtroAnimado},fps=${it.fps}" ` +
                        `-c:v libwebp -lossless 0 -q:v ${it.q} -loop 0 -pix_fmt yuva420p ` +
                        `"${outputPath}" -y`
                    );
                    tamano = fs.statSync(outputPath).size;
                    duracion = it.t;
                    console.log(`   🎞️ ${it.t}s fps=${it.fps} q=${it.q} → ${(tamano / 1024).toFixed(0)} KB`);
                    if (tamano <= LIMITE) break;
                }
                await ejecutar(
                    `ffmpeg -i "${inputPath}" -vn -t ${duracion} -c:a libopus -ac 1 -b:a 32k ` +
                    `"${audioPath}" -y`
                );
                await addMetadata(outputPath, packData.nombre, packData.autor);

                const stickerBuffer = fs.readFileSync(outputPath);
                const audioBuffer = fs.readFileSync(audioPath);

                let enviadoConAudio = false;
                let ultimoErrorAudio;
                for (let intento = 1; intento <= 3; intento++) {
                    try {
                        await enviarStickerConAudio(sock, chatId, stickerBuffer, audioBuffer, replyOpts);
                        enviadoConAudio = true;
                        console.log(`✅ Sticker con audio enviado (intento ${intento})`);
                        break;
                    } catch (e) {
                        ultimoErrorAudio = e;
                        console.error(`⚠️ Intento ${intento} falló el sticker con audio:`, e.message);
                        if (intento === 3) break;
                    }
                }
                if (!enviadoConAudio) {
                    console.error('⚠️ Falló el sticker con audio, enviando sin audio:', ultimoErrorAudio?.message, ultimoErrorAudio?.stack);
                    try {
                        await sock.sendMessage(chatId, { sticker: stickerBuffer }, replyOpts);
                        console.log('✅ Sticker animado enviado (sin audio)');
                        return;
                    } catch (e2) {
                        console.error('⚠️ Falló el sticker sin audio, enviando sticker estítico:', e2.message);
                        const staticPath = path.join(tmpDir, `static_${stamp}.webp`);
                        await ejecutar(
                            `ffmpeg -i "${inputPath}" -vf "${filtro}" -c:v libwebp -lossless 0 -q:v 80 -pix_fmt yuva420p "${staticPath}" -y`
                        );
                        await addMetadata(staticPath, packData.nombre, packData.autor);
                        await sock.sendMessage(chatId, { sticker: fs.readFileSync(staticPath) }, replyOpts);
                        console.log('✅ Sticker enviado (fallback estítico)');
                        return;
                    }
                }
                return;
            }

            console.log(`🎨 Creando sticker (pack: ${packData.nombre} | ${packData.autor})...`);
            await ejecutar(
                `ffmpeg -i "${inputPath}" ` +
                `-vf "${filtro}" ` +
                `-c:v libwebp -lossless 0 -q:v 80 -pix_fmt yuva420p ` +
                `"${outputPath}" -y`
            );
            console.log(`🏷️ Añadiendo firma (${packData.nombre} | ${packData.autor})...`);
            await addMetadata(outputPath, packData.nombre, packData.autor);

            const stickerBuffer = fs.readFileSync(outputPath);
            await sock.sendMessage(chatId, { sticker: stickerBuffer }, replyOpts);
            console.log('✅ Sticker enviado con firma');
        } catch (error) {
            console.error('Error creando sticker:', error.message, error.stack);
            await sock.sendMessage(chatId, { text: '❌ No se pudo crear el sticker.' });
        } finally {
            for (const p of [inputPath, outputPath, audioPath]) {
                try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (e) {}
            }
        }
    }
};
