/**
 * __NAME__ con PM2: que vuelva solo si se cae o si la máquina se reinicia.
 *
 *   npm install -g pm2
 *   pm2 start deploy/ecosystem.config.cjs     (desde la carpeta del proyecto)
 *   pm2 save && pm2 startup
 *
 * Para actualizar: pm2 startOrReload deploy/ecosystem.config.cjs --update-env
 *
 * En un Linux con systemd, `sudo bash deploy/instalar.sh` deja más cerrado lo mismo.
 */
const { existsSync } = require('node:fs');

/**
 * El firmante, si ya sacaste la clave del .env (npm run firmante -- preparar 0xTuWallet).
 * Solo protege con OTRO usuario: con el del agente, quien entre en el agente lee firmante.env.
 * Con pm2 como root: quita las barras de uid y gid, aquí y en el agente. El grupo es el del
 * agente, que así puede usar el socket.
 */
const firmante = {
  name: '__NAME__-firmante',
  cwd: `${__dirname}/..`,
  script: 'src/firmante.ts',
  interpreter: 'node',
  exec_mode: 'fork',
  filter_env: ['SSH_'],
  time: true,
  // uid: 'mi-agente-firma',
  // gid: 'mi-agente',
};

module.exports = {
  apps: [
    ...(existsSync(`${__dirname}/../firmante.env`) ? [firmante] : []),
    {
      name: '__NAME__',
      cwd: `${__dirname}/..`,
      // Directo a tsx y en modo fork, NO `npm start`: con npm de por medio, pm2 elige
      // el modo cluster y la salida del agente no llega a sus registros, así que un
      // fallo pasa en silencio. A nosotros nos costó una tarea en mainnet.
      script: 'node_modules/.bin/tsx',
      args: 'src/server.ts',
      interpreter: 'none',
      exec_mode: 'fork',
      // Sin las variables SSH_* de tu sesión: con `--update-env` desde SSH, tu IP
      // (SSH_CLIENT, SSH_CONNECTION) acabaría en el entorno del agente y en la
      // lista que guarda `pm2 save`. Un reinicio no quita las que ya tenga: para
      // eso, `pm2 delete __NAME__` y arrancarlo otra vez con este archivo.
      filter_env: ['SSH_'],
      instances: 1,
      autorestart: true,
      max_restarts: 10,
      time: true,
      // MÁS que APAGADO_SEGUNDOS (110): pm2 mata a los 1,6 s si no se le dice otra
      // cosa, y se llevaría por delante una pregunta ya cobrada.
      kill_timeout: 115000,
      // NO COMO ROOT (README, «Ni como root»). Si arrancas pm2 como root, quita
      // las barras de estas dos líneas y pon el usuario que creaste para este
      // agente. El primer cambio de usuario pide `pm2 delete __NAME__` y arrancarlo
      // otra vez con este archivo; después, los reinicios lo conservan. Si arrancas
      // pm2 con ese usuario, no hacen falta.
      // uid: 'mi-agente',
      // gid: 'mi-agente',
      // Detrás de un proxy en esta máquina: solo él llega al puerto, y el límite por
      // IP cuenta a cada cliente y no a todos como uno. Sin proxy, quita estas dos.
      env: { HOST: '127.0.0.1', TRAS_PROXY: '1' },
    },
  ],
};
