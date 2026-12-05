import { registerHooks } from 'node:module';

const nativeModules = new Set([
  '@system.serviceclient',
  '@system.alarm',
  '@system.battery'
]);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (nativeModules.has(specifier)) {
      return {
        url: 'vela-mock:' + specifier,
        shortCircuit: true
      };
    }

    return nextResolve(specifier, context);
  },

  load(url, context, nextLoad) {
    if (url.startsWith('vela-mock:')) {
      return {
        format: 'module',
        source: 'export default null;',
        shortCircuit: true
      };
    }

    return nextLoad(url, context);
  }
});