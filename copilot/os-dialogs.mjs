// Native OS Open/Save file dialogs and YAML creation helpers for the
// Copilot Canvas Node server (matching Electron's provider-flows-electron.ts
// so both hosts share the exact same provider.open / provider.create RPC flows).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { toYaml } from '../engine/serializers/yaml.mjs';

function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });
    child.once('error', reject);
    child.once('close', (code) => {
      if (code !== 0 && !stdout.trim()) {
        // User cancellation exits non-zero in zenity/osascript; treat empty stdout as cancel.
        resolve(null);
        return;
      }
      resolve(stdout.trim() || null);
    });
  });
}

function psSingleQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

async function openDialogWin32({ title = 'Open noggin', defaultPath }) {
  const initDir = defaultPath && fs.existsSync(defaultPath)
    ? (fs.statSync(defaultPath).isDirectory() ? defaultPath : path.dirname(defaultPath))
    : undefined;
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '[System.Windows.Forms.Application]::EnableVisualStyles()',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
    `$dlg.Title = ${psSingleQuote(title)}`,
    "$dlg.Filter = 'Noggin YAML (*.yaml;*.yml)|*.yaml;*.yml|All files (*.*)|*.*'",
    ...(initDir ? [`$dlg.InitialDirectory = ${psSingleQuote(initDir)}`] : []),
    'if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dlg.FileName) }',
    '$owner.Dispose()',
  ].join('; ');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', encoded]);
}

async function saveDialogWin32({
  title = 'Create new noggin',
  defaultPath,
  defaultFilename = '.noggin.yaml',
  filter = 'Noggin YAML (*.yaml)|*.yaml|All files (*.*)|*.*',
  defaultExt = 'yaml',
}) {
  const initDir = defaultPath && fs.existsSync(defaultPath)
    ? (fs.statSync(defaultPath).isDirectory() ? defaultPath : path.dirname(defaultPath))
    : undefined;
  const script = [
    'Add-Type -AssemblyName System.Windows.Forms',
    '[System.Windows.Forms.Application]::EnableVisualStyles()',
    '$owner = New-Object System.Windows.Forms.Form',
    '$owner.TopMost = $true',
    '$dlg = New-Object System.Windows.Forms.SaveFileDialog',
    `$dlg.Title = ${psSingleQuote(title)}`,
    `$dlg.FileName = ${psSingleQuote(defaultFilename)}`,
    `$dlg.Filter = ${psSingleQuote(filter)}`,
    `$dlg.DefaultExt = ${psSingleQuote(defaultExt)}`,
    ...(initDir ? [`$dlg.InitialDirectory = ${psSingleQuote(initDir)}`] : []),
    'if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dlg.FileName) }',
    '$owner.Dispose()',
  ].join('; ');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', encoded]);
}

async function openDialogDarwin({ title = 'Open noggin', defaultPath }) {
  const defaultLoc = defaultPath && fs.existsSync(defaultPath)
    ? ` default location POSIX file ${JSON.stringify(defaultPath)}`
    : '';
  const script = `POSIX path of (choose file with prompt ${JSON.stringify(title)} of type {"yaml", "yml"}${defaultLoc})`;
  return runCommand('osascript', ['-e', script]);
}

async function saveDialogDarwin({ title = 'Create new noggin', defaultPath, defaultFilename = '.noggin.yaml' }) {
  const defaultLoc = defaultPath && fs.existsSync(defaultPath)
    ? ` default location POSIX file ${JSON.stringify(defaultPath)}`
    : '';
  const script = `POSIX path of (choose file name with prompt ${JSON.stringify(title)} default name ${JSON.stringify(defaultFilename)}${defaultLoc})`;
  return runCommand('osascript', ['-e', script]);
}

async function openDialogLinux({ title = 'Open noggin', defaultPath }) {
  const args = ['--file-selection', `--title=${title}`, '--file-filter=Noggin YAML | *.yaml *.yml'];
  if (defaultPath) args.push(`--filename=${defaultPath.endsWith('/') ? defaultPath : `${defaultPath}/`}`);
  return runCommand('zenity', args);
}

async function saveDialogLinux({
  title = 'Create new noggin',
  defaultPath,
  defaultFilename = '.noggin.yaml',
  linuxFilter = 'Noggin YAML | *.yaml',
}) {
  const args = ['--file-selection', '--save', '--confirm-overwrite', `--title=${title}`, `--file-filter=${linuxFilter}`];
  const base = defaultPath ? path.join(defaultPath, defaultFilename) : defaultFilename;
  args.push(`--filename=${base}`);
  return runCommand('zenity', args);
}

export async function pickOpenFileNative(opts = {}) {
  let chosen = null;
  if (process.platform === 'win32') chosen = await openDialogWin32(opts);
  else if (process.platform === 'darwin') chosen = await openDialogDarwin(opts);
  else chosen = await openDialogLinux(opts);
  return chosen ? pathToFileURL(path.resolve(chosen)).href : null;
}

export async function pickSaveFileNative(opts = {}) {
  let chosen = null;
  if (process.platform === 'win32') chosen = await saveDialogWin32(opts);
  else if (process.platform === 'darwin') chosen = await saveDialogDarwin(opts);
  else chosen = await saveDialogLinux(opts);
  return chosen ? path.resolve(chosen) : null;
}

export function seedNogginYamlFile(filePath, { title, doc } = {}) {
  const resolved = path.resolve(filePath);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  if (!fs.existsSync(resolved)) {
    const cleanTitle = typeof title === 'string' ? title.trim() : '';
    const initialDoc = doc ?? {
      schemaVersion: 1,
      ...(cleanTitle ? { title: cleanTitle } : {}),
      items: [],
    };
    fs.writeFileSync(resolved, toYaml(initialDoc), 'utf8');
  }
  return pathToFileURL(resolved).href;
}

export function createNodeProviderFlows({ getWorkspacePath } = {}) {
  return {
    async describe(scheme) {
      if (scheme === 'file://' || scheme === 'file') {
        return { displayName: 'Local file', description: 'YAML file on disk. Watched for external edits.' };
      }
      if (scheme === 'https://' || scheme === 'https' || scheme === 'http://' || scheme === 'http') {
        return { displayName: 'Public URL (read-only)', description: 'Read-only YAML document fetched over HTTP(S).' };
      }
      return {};
    },

    async pickToOpen(scheme, hints) {
      if (scheme !== 'file://' && scheme !== 'file') return null;
      const defaultPath = (typeof hints?.defaultPath === 'string' && hints.defaultPath) || getWorkspacePath?.() || undefined;
      return pickOpenFileNative({ title: 'Open noggin', defaultPath });
    },

    async create(scheme, hints) {
      if (scheme !== 'file://' && scheme !== 'file') return null;
      const defaultPath = (typeof hints?.defaultPath === 'string' && hints.defaultPath) || getWorkspacePath?.() || undefined;
      const defaultFilename = (typeof hints?.defaultFilename === 'string' && hints.defaultFilename.trim()) || '.noggin.yaml';
      const title = typeof hints?.title === 'string' ? hints.title : undefined;
      const chosenPath = await pickSaveFileNative({ title: 'Create new noggin', defaultPath, defaultFilename });
      if (!chosenPath) return null;
      return seedNogginYamlFile(chosenPath, { title });
    },
  };
}
