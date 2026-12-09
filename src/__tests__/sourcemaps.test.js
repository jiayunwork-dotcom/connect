/* eslint-env jest */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  SENTRY_SOURCEMAP_IGNORE,
  SOURCE_MAPPING_URL_RE,
  removeMapFiles,
  stripMappingReferences,
  stripMappingReferencesFromSource,
  stripProductionSourcemaps,
} = require('../../config/build/sourcemaps');

describe('production sourcemap handling', () => {
  let root;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'sourcemap-test-'));
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  function writeFile(rel, contents) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, contents);
    return full;
  }

  describe('stripMappingReferencesFromSource', () => {
    it('removes an external JS sourceMappingURL comment', () => {
      const js = 'var a = 1;\n//# sourceMappingURL=index.js.map\n';
      expect(stripMappingReferencesFromSource(js)).toBe('var a = 1;\n');
    });

    it('removes //@ style and inline data-URI references', () => {
      const js = 'var b = 2;\n//@ sourceMappingURL=data:application/json;base64,eyJ2ZXJzaW9uIjozfQ==\n';
      expect(stripMappingReferencesFromSource(js)).toBe('var b = 2;\n');
    });

    it('removes CSS block sourceMappingURL comments', () => {
      const css = '.a { color: red; }\n/*# sourceMappingURL=index.css.map */\n';
      expect(stripMappingReferencesFromSource(css)).toBe('.a { color: red; }\n');
    });

    it('leaves code without a mapping reference untouched', () => {
      const js = 'var a = 1;\nvar b = 2;\n';
      expect(stripMappingReferencesFromSource(js)).toBe(js);
    });

    it('matches every supported reference shape via the regex', () => {
      expect('//# sourceMappingURL=a.js.map').toMatch(SOURCE_MAPPING_URL_RE);
      expect('//@ sourceMappingURL=a.js.map').toMatch(SOURCE_MAPPING_URL_RE);
      expect('/*# sourceMappingURL=a.css.map */').toMatch(SOURCE_MAPPING_URL_RE);
      expect('/*@ sourceMappingURL=data:application/json;base64,xx */').toMatch(SOURCE_MAPPING_URL_RE);
      expect('const code = 1; // not a mapping').not.toMatch(SOURCE_MAPPING_URL_RE);
    });
  });

  describe('removeMapFiles', () => {
    it('deletes nested .map files but keeps all other output', async () => {
      writeFile('assets/index.js', 'var a=1;');
      writeFile('assets/index.js.map', '{"version":3}');
      writeFile('assets/index.css', '.a{}');
      writeFile('sw.js.map', '{}');
      writeFile('index.html', '<html></html>');

      await removeMapFiles(root);

      expect(fs.existsSync(path.join(root, 'assets/index.js'))).toBe(true);
      expect(fs.existsSync(path.join(root, 'assets/index.css'))).toBe(true);
      expect(fs.existsSync(path.join(root, 'index.html'))).toBe(true);
      expect(fs.existsSync(path.join(root, 'assets/index.js.map'))).toBe(false);
      expect(fs.existsSync(path.join(root, 'sw.js.map'))).toBe(false);
    });
  });

  describe('stripMappingReferences', () => {
    it('strips references from JS and CSS across nested directories', async () => {
      writeFile('assets/index.js', 'var a=1;\n//# sourceMappingURL=index.js.map\n');
      writeFile('assets/index.css', '.a{}\n/*# sourceMappingURL=index.css.map */\n');
      writeFile('assets/plain.js', 'var kept = true;\n');

      await stripMappingReferences(root);

      expect(fs.readFileSync(path.join(root, 'assets/index.js'), 'utf8')).toBe('var a=1;\n');
      expect(fs.readFileSync(path.join(root, 'assets/index.css'), 'utf8')).toBe('.a{}\n');
      expect(fs.readFileSync(path.join(root, 'assets/plain.js'), 'utf8')).toBe('var kept = true;\n');
    });
  });

  describe('stripProductionSourcemaps plugin', () => {
    it('declares a post build plugin with the expected lifecycle hooks', () => {
      const plugin = stripProductionSourcemaps();
      expect(plugin.name).toBe('strip-production-sourcemaps');
      expect(plugin.apply).toBe('build');
      expect(plugin.enforce).toBe('post');
      expect(typeof plugin.configResolved).toBe('function');
      expect(typeof plugin.closeBundle).toBe('function');
    });

    it('removes maps and references from the resolved output directory on closeBundle', async () => {
      writeFile('dist/assets/explorer.js', 'var e=1;\n//# sourceMappingURL=explorer.js.map\n');
      writeFile('dist/assets/explorer.js.map', '{"version":3}');
      writeFile('dist/sw.js', '// sw\n//# sourceMappingURL=sw.js.map\n');
      writeFile('dist/sw.js.map', '{}');

      const plugin = stripProductionSourcemaps();
      plugin.configResolved({ root, build: { outDir: 'dist' } });
      await plugin.closeBundle();

      expect(fs.existsSync(path.join(root, 'dist/assets/explorer.js.map'))).toBe(false);
      expect(fs.existsSync(path.join(root, 'dist/sw.js.map'))).toBe(false);
      expect(fs.readFileSync(path.join(root, 'dist/assets/explorer.js'), 'utf8')).toBe('var e=1;\n');
      expect(fs.readFileSync(path.join(root, 'dist/sw.js'), 'utf8')).toBe('// sw\n');
    });
  });

  describe('Sentry upload exclusions', () => {
    it('never uploads service worker or standalone workbox maps', () => {
      const ignored = SENTRY_SOURCEMAP_IGNORE.join('\n');
      expect(ignored).toContain('sw.js');
      expect(ignored).toContain('sw.js.map');
      expect(ignored).toMatch(/workbox-\[0-9a-f\]\*\.js/);
      expect(ignored).toMatch(/workbox-\[0-9a-f\]\*\.js\.map/);
    });
  });
});
