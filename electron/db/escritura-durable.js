const fs = require('node:fs');
const path = require('node:path');

function sincronizarDirectorio(dir, plataforma = process.platform) {
  let fd;
  try {
    fd = fs.openSync(dir, 'r');
    fs.fsyncSync(fd);
  } catch (e) {
    if (plataforma !== 'win32' || e.code !== 'EPERM') throw e;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function escribirDurable(ruta, contenido) {
  const temporal = ruta + '.tmp';
  const fd = fs.openSync(temporal, 'w');
  try {
    fs.writeFileSync(fd, contenido);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temporal, ruta);
  sincronizarDirectorio(path.dirname(ruta));
}

module.exports = { escribirDurable, sincronizarDirectorio };
