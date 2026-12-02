const base = require('./sticker');

module.exports = {
    name: 'c',
    alias: ['cg', 'crearsticker', 'conaudio'],
    desc: 'Crea sticker con audio (respondiendo a un video).',
    timeout: 1800000,
    async execute(sock, msg, args, ctx) {
        return await base.execute(sock, msg, args, ctx);
    }
};
