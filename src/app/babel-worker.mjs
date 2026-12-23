import { createRequire } from 'node:module';

process.env.NODE_ENV = 'development';
let idle;
const arm = () => {
  clearTimeout(idle);
  idle = setTimeout(() => process.exit(0), 60_000);
};
arm();
process.on('message', async ({ id, root, file, source }) => {
  arm();
  try {
    const req = createRequire(root + '/package.json');
    let core;
    try {
      core = req('@babel/core');
    } catch {
      core = createRequire(req.resolve('vite-plugin-babel'))('@babel/core');
    }
    const out = await core.transformAsync(source, {
      filename: file,
      babelrc: false,
      configFile: false,
      sourceMaps: true,
      parserOpts: { sourceType: 'module', plugins: ['typescript', 'jsx'] },
      plugins: [[req.resolve('babel-plugin-react-compiler'), { compilationMode: 'annotation' }]]
    });
    process.send({ id, code: out.code, map: out.map });
  } catch (error) {
    process.send({ id, error: String(error?.message ?? error) });
  }
});
process.on('disconnect', () => process.exit(0));
