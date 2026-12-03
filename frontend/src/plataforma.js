import { Capacitor, registerPlugin } from '@capacitor/core';

const cachePlugins = new Map();

export function esAppNativa() {
  try {
    return typeof window !== 'undefined' && !window.api?.chooseDataLocation && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function pluginNativo(nombre) {
  if (!cachePlugins.has(nombre)) {
    cachePlugins.set(nombre, registerPlugin(nombre));
  }
  return cachePlugins.get(nombre);
}
