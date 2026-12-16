// `pooldrill validate` end to end: argument parsing, the file read, both
// validators, the terminal output, and the exit status — driven in-process
// through run(), the same function the binary calls.
//
// Valid input reuses the M1.9 fixture corpus in packages/core. Broken
// input lives in ./fixtures so the canonical fixtures stay valid.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { run } from '../src/cli.js';

const here = fileURLToPath(new URL('.', import.meta.url));
const fixture = (name: string): string => join(here, 'fixtures', name);
const coreFixture = (name: string): string =>
  join(here, '../../../packages/core/test', name);

interface Invocation {
  exitCode: number;
  stdout: string;
  stderr: string;
}

async function pooldrill(...args: string[]): Promise<Invocation> {
  let stdout = '';
  let stderr = '';
  const exitCode = await run(args, {
    stdout: (text) => (stdout += text),
    stderr: (text) => (stderr += text),
  });
  return { exitCode, stdout, stderr };
}

/** A Node stack frame, as it would appear in an unhandled-error dump. */
const STACK_FRAME = /^\s+at .+:\d+:\d+\)?$/m;

describe('pooldrill validate: valid drills', () => {
  it('reports success for an M1.9 fixture and exits 0', async () => {
    const result = await pooldrill(
      'validate',
      coreFixture('fixtures/stop-shot-repetition.pooldrill.json'),
    );
    expect(result).toEqual({
      exitCode: 0,
      stdout: 'Valid drill: Straight stop shot to the foot-left pocket\n',
      stderr: '',
    });
  });

  it('stays lenient: a drill carrying unknown properties is valid', async () => {
    const result = await pooldrill(
      'validate',
      coreFixture('round-trip/unknown-fields.pooldrill.json'),
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/^Valid drill: /);
    expect(result.stderr).toBe('');
  });
});

describe('pooldrill validate: failures', () => {
  let scratch: string;
  beforeAll(async () => {
    scratch = await mkdtemp(join(tmpdir(), 'pooldrill-cli-'));
  });
  afterAll(async () => {
    await rm(scratch, { recursive: true, force: true });
  });

  it.each([['validate'], ['validate', '--strict'], ['show']])(
    'rejects an impossible count success criterion via %j without stdout',
    async (...args) => {
      const source = coreFixture('fixtures/stop-shot-repetition.pooldrill.json');
      const drill = JSON.parse(await readFile(source, 'utf-8'));
      drill.success = { mode: 'count', attempts: 3, target: 10 };
      const path = join(scratch, 'invalid-target.pooldrill.json');
      await writeFile(path, JSON.stringify(drill));

      const result = await pooldrill(...args, path);
      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(`Semantic validation failed: ${path} (1 issue)`);
      expect(result.stderr).toContain(
        'SUCCESS_TARGET_EXCEEDS_ATTEMPTS at success.target, success.attempts',
      );
      expect(result.stderr).toMatch(/target.*exceed.*attempts/i);
      expect(result.stderr).not.toMatch(STACK_FRAME);
    },
  );

  it('reports a missing file as a read error without a stack trace', async () => {
    const path = join(scratch, 'does-not-exist.json');
    const result = await pooldrill('validate', path);

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(new RegExp(`^Cannot read file: ${escape(path)}\n`));
    expect(result.stderr).toContain('ENOENT');
    expect(result.stderr).not.toMatch(STACK_FRAME);
  });

  it('reports an unreadable path (a directory) as a read error', async () => {
    const result = await pooldrill('validate', scratch);

    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toMatch(/^Cannot read file: /);
    expect(result.stderr).toContain('EISDIR');
    expect(result.stderr).not.toMatch(STACK_FRAME);
  });

  it('reports malformed JSON as invalid JSON, before any validation', async () => {
    const path = fixture('invalid-json.pooldrill.json');
    const result = await pooldrill('validate', path);

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(new RegExp(`^Invalid JSON: ${escape(path)}\n  \\S`));
    expect(result.stderr).not.toMatch(/Schema validation|Semantic validation/);
    expect(result.stderr).not.toMatch(STACK_FRAME);
  });

  it('reports shape errors as a schema failure, with paths and messages', async () => {
    const path = fixture('schema-invalid.pooldrill.json');
    const result = await pooldrill('validate', path);

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(
      new RegExp(`^Schema validation failed: ${escape(path)} \\(3 errors\\)\n`),
    );
    expect(result.stderr).toContain("  (root): must have required property 'title'\n");
    expect(result.stderr).toContain(
      '  /balls/1/role: must be equal to one of the allowed values (cue, object, obstacle)\n',
    );
    // Shape failure stops the pipeline: no semantic codes appear.
    expect(result.stderr).not.toMatch(/Semantic validation|[A-Z]+_[A-Z_]+/);
  });

  it('reports semantic issues with code, paths, and message', async () => {
    const path = fixture('semantic-invalid.pooldrill.json');
    const result = await pooldrill('validate', path);

    expect(result.exitCode).not.toBe(0);
    expect(result.stdout).toBe('');
    const lines = result.stderr.split('\n');
    expect(lines[0]).toBe(`Semantic validation failed: ${path} (2 issues)`);
    expect(lines[1]).toBe('  UNKNOWN_BALL_REF at shots[0].ballId');
    expect(lines[2]).toMatch(/^ {4}Shot references unknown ball id "missing"/);
    expect(lines[3]).toBe('  BALL_OVERLAP at balls[0], balls[1]');
    expect(lines[4]).toMatch(/^ {4}Balls "white" and "target" overlap/);
  });

  it('prints a pathless semantic issue as its code alone', async () => {
    const result = await pooldrill('validate', fixture('no-cue-ball.pooldrill.json'));

    expect(result.exitCode).not.toBe(0);
    const lines = result.stderr.split('\n');
    expect(lines[1]).toBe('  CUE_BALL_COUNT_INVALID');
    expect(lines[2]).toMatch(/^ {4}\S/);
  });

  describe('format version, checked by migrate() before the schema', () => {
    /** Writes `text` to a scratch file and returns its path. */
    async function scratchFile(name: string, text: string): Promise<string> {
      const path = join(scratch, name);
      await writeFile(path, text);
      return path;
    }

    /** The valid stop-shot fixture with `changes` applied. */
    async function variant(
      name: string,
      changes: (drill: Record<string, unknown>) => void,
    ): Promise<string> {
      const source = coreFixture('fixtures/stop-shot-repetition.pooldrill.json');
      const drill = JSON.parse(await readFile(source, 'utf-8')) as Record<string, unknown>;
      changes(drill);
      return scratchFile(name, JSON.stringify(drill));
    }

    it.each([['validate'], ['validate', '--strict'], ['show']])(
      'rejects unsupported version "0.2" via %j, naming the supported version',
      async (...args) => {
        const path = await variant('v0.2.pooldrill.json', (d) => (d.formatVersion = '0.2'));
        const result = await pooldrill(...args, path);

        expect(result.exitCode).toBe(1);
        expect(result.stdout).toBe('');
        expect(result.stderr.split('\n')).toEqual([
          `Format version check failed: ${path} (1 issue)`,
          '  FORMAT_VERSION_UNSUPPORTED at formatVersion',
          '    formatVersion "0.2" is not supported; this build reads exactly "0.1". ' +
            'Format 0.x offers no compatibility promise in either direction (ADR-0001).',
          '',
        ]);
        expect(result.stderr).not.toMatch(STACK_FRAME);
      },
    );

    it('with --strict, still warns on an unsupported version without changing the exit code', async () => {
      const path = await variant('v0.2-typo.pooldrill.json', (d) => {
        d.formatVersion = '0.2';
        d.titel = 'typo';
      });
      const result = await pooldrill('validate', '--strict', path);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      const lines = result.stderr.split('\n');
      expect(lines[0]).toBe(`Format version check failed: ${path} (1 issue)`);
      expect(lines.slice(3)).toEqual([
        `Strict mode: 1 unknown property in ${path}`,
        '  warning: /titel: unknown property "titel"',
        '',
      ]);
    });

    it('rejects a missing version', async () => {
      const path = await variant('no-version.pooldrill.json', (d) => delete d.formatVersion);
      const result = await pooldrill('validate', path);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      const lines = result.stderr.split('\n');
      expect(lines[0]).toBe(`Format version check failed: ${path} (1 issue)`);
      expect(lines[1]).toBe('  FORMAT_VERSION_MISSING at formatVersion');
      expect(lines[2]).toBe('    The document has no formatVersion; this build reads "0.1".');
      expect(result.stderr).not.toMatch(/Schema validation|Semantic validation/);
    });

    it('rejects a numeric version (0.1, not "0.1")', async () => {
      const path = await variant('numeric-version.pooldrill.json', (d) => (d.formatVersion = 0.1));
      const result = await pooldrill('validate', path);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      const lines = result.stderr.split('\n');
      expect(lines[0]).toBe(`Format version check failed: ${path} (1 issue)`);
      expect(lines[1]).toBe('  FORMAT_VERSION_INVALID at formatVersion');
      expect(lines[2]).toMatch(/^ {4}formatVersion must be a "MAJOR\.MINOR" string .*got a number\.$/);
      expect(result.stderr).not.toMatch(/Schema validation|Semantic validation/);
    });

    it.each([
      ['an array', '[]'],
      ['null', 'null'],
      ['a string', '"0.1"'],
    ])('rejects a non-object root (%s) and prints the code alone', async (label, text) => {
      const path = await scratchFile(`root-${label.replace(/\W+/g, '-')}.json`, text);
      const result = await pooldrill('validate', path);

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr.split('\n')).toEqual([
        `Format version check failed: ${path} (1 issue)`,
        '  DOCUMENT_NOT_OBJECT',
        '    A drill document must be a JSON object.',
        '',
      ]);
    });
  });
});

describe('pooldrill: invocation', () => {
  it('prints help listing the validate command', async () => {
    const result = await pooldrill('--help');
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/^Usage: pooldrill /);
    expect(result.stdout).toContain('validate [options] <drill.json>');
  });

  it('prints help for validate', async () => {
    const result = await pooldrill('validate', '--help');
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/^Usage: pooldrill validate \[options\] <drill\.json>/);
  });

  it('fails when validate is given no file', async () => {
    const result = await pooldrill('validate');
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("missing required argument 'drill.json'");
  });
});

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
