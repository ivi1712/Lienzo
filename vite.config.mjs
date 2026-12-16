import {defineConfig} from 'vite';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, extname, resolve} from 'node:path';

const require = createRequire(import.meta.url);
const scriptExtensions = new Set(['.ts','.tsx','.js','.css']);
const localFiles = {
  name: 'standalone-local-files',
  setup(bundle) {
    bundle.onResolve({filter: /.*/}, args => {
      if (args.kind === 'entry-point') {
        return {path:resolve(args.path),namespace:'viewer-file'};
      }
      if (!args.path.startsWith('.')) {
        return {path:require.resolve(args.path,{paths:[dirname(args.importer)]}),namespace:'viewer-file'};
      }
      const path=resolve(dirname(args.importer),args.path);
      if (scriptExtensions.has(extname(path))) return {path,namespace:'viewer-file'};
      for (const ext of ['.ts','.tsx','.js']) {
        try {
          const candidate=require.resolve(path+ext);
          return {path:candidate,namespace:'viewer-file'};
        } catch (error) {
          if (error.code !== 'MODULE_NOT_FOUND') throw error;
        }
      }
      return {errors:[{text:'No se pudo resolver '+args.path+' desde '+args.importer}]};
    });
    bundle.onLoad({filter: /.*/, namespace:'viewer-file'},async ({path})=>({
      contents:await readFile(path,'utf8'),
      loader:path.endsWith('.css')?'text':extname(path).slice(1)
    }));
  }
};

export default defineConfig({
  base: './',
  optimizeDeps: {
    esbuildOptions: {
      plugins: [{
        name: 'dependency-relative-files',
        setup(bundle) {
          bundle.onResolve({filter:/^\.\//}, args=>{
            if (!/[\\/]node_modules[\\/]/.test(args.importer)) return;
            return {path:require.resolve(resolve(dirname(args.importer),args.path))};
          });
        }
      }]
    }
  },

  plugins: [{
    name: 'standalone-viewer',
    resolveId(id) { return id === 'virtual:viewer' ? '\0viewer' : null },
    async load(id) {
      if (id !== '\0viewer') return;
      const result = await build({
        entryPoints: ['src/standalone.tsx'], bundle: true, write: false,
        format: 'iife', minify: true, target: 'es2022', plugins:[localFiles],
        tsconfigRaw: {}, jsx: 'automatic', define: {'process.env.NODE_ENV':'"production"'}
      });
      return 'export default ' + JSON.stringify(result.outputFiles[0].text);
    },
    configureServer(server) {
      server.watcher.on('change', path => {
        if (!/[\\/]src[\\/]/.test(path)) return;
        const module = server.moduleGraph.getModuleById('\0viewer');
        if (module) server.moduleGraph.invalidateModule(module);
      });
    }
  }]
});