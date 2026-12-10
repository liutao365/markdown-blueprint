'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const vscode = require('vscode');

const CDN_HOSTS =
  'https://registry.npmmirror.com https://unpkg.com https://cdn.jsdelivr.net';

let panel = null;
let currentUri = null;
let refreshTimer = null;

function activate(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('markdownBlueprint.openPreview', () =>
      openPreview(context, false)),
    vscode.commands.registerCommand('markdownBlueprint.openPreviewToSide', () =>
      openPreview(context, true)),
    vscode.commands.registerCommand('markdownBlueprint.openInBrowser', () =>
      openInBrowser(context, false)),
    vscode.workspace.onDidSaveTextDocument((doc) => {
      if (isCurrent(doc) && panel) scheduleRender(context);
    }),
    vscode.window.onDidChangeActiveColorTheme(() => {
      if (panel) scheduleRender(context);
    })
  );
}

function deactivate() {
  if (refreshTimer) {
    clearTimeout(refreshTimer);
    refreshTimer = null;
  }
  panel = null;
}

function isCurrent(doc) {
  return !!doc && !!currentUri && doc.uri.toString() === currentUri;
}

function isMarkdown(doc) {
  return doc.languageId === 'markdown' || /\.(md|markdown|mdown|mkd)$/i.test(doc.fileName);
}

async function openPreview(context, toSide) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || !isMarkdown(editor.document)) {
    vscode.window.showWarningMessage('请先打开一个 Markdown 文件再预览。');
    return;
  }

  const doc = editor.document;
  currentUri = doc.uri.toString();

  if (panel) {
    panel.title = `预览：${path.basename(doc.fileName)}`;
    panel.reveal(undefined, true);
    render(context);
    return;
  }

  panel = vscode.window.createWebviewPanel(
    'markdownBlueprint.preview',
    `预览：${path.basename(doc.fileName)}`,
    toSide ? vscode.ViewColumn.Beside : (editor.viewColumn || vscode.ViewColumn.One),
    {
      enableScripts: true,
      retainContextWhenHidden: true,
      localResourceRoots: resourceRoots(doc)
    }
  );
  panel.iconPath = vscode.Uri.file(path.join(context.extensionPath, 'media', 'icon.png'));

  panel.webview.onDidReceiveMessage((message) => {
    if (!message) return;
    if (message.type === 'openLink' && message.href) {
      openLink(message.href);
    } else if (message.type === 'print') {
      openInBrowser(context, true);
    }
  });

  panel.onDidDispose(() => {
    panel = null;
    currentUri = null;
  });

  render(context);
}

function scheduleRender(context) {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    render(context);
  }, 150);
}

function docDir(doc) {
  if (doc.uri.scheme === 'file') return path.dirname(doc.uri.fsPath);
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri) ||
    (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0]);
  if (folder) return folder.uri.fsPath;
  return os.tmpdir();
}

function resourceRoots(doc) {
  const roots = [vscode.Uri.file(docDir(doc))];
  for (const folder of vscode.workspace.workspaceFolders || []) {
    if (!roots.some((uri) => uri.fsPath === folder.uri.fsPath)) roots.push(folder.uri);
  }
  return roots;
}

function render(context) {
  if (!panel) return;
  const doc = findDocument();
  if (!doc) {
    panel.webview.html = emptyPage();
    return;
  }

  currentUri = doc.uri.toString();
  panel.title = `预览：${path.basename(doc.fileName)}`;
  panel.webview.options = {
    enableScripts: true,
    localResourceRoots: resourceRoots(doc)
  };

  panel.webview.html = buildHtml(context, doc, {
    base: panel.webview.asWebviewUri(vscode.Uri.file(docDir(doc))).toString().replace(/\/?$/, '/'),
    autoPrint: false,
    cspSource: panel.webview.cspSource
  });
}

function findDocument() {
  if (currentUri) {
    const found = vscode.workspace.textDocuments.find(
      (doc) => doc.uri.toString() === currentUri
    );
    if (found) return found;
  }
  const editor = vscode.window.activeTextEditor;
  return editor ? editor.document : null;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function jsLiteral(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function detectTitle(source, doc) {
  const frontMatter = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (frontMatter) {
    const title = /^title\s*:\s*(.+)$/m.exec(frontMatter[1]);
    if (title) return title[1].trim().replace(/^["']|["']$/g, '');
  }
  const heading = /^#\s+(.+?)\s*$/m.exec(source);
  if (heading) return heading[1].trim();
  return path.basename(doc.fileName).replace(/\.(md|markdown|mdown|mkd)$/i, '');
}

function loadTemplate(context) {
  const file = path.join(context.extensionPath, 'media', 'template.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function currentTheme() {
  const kind = vscode.window.activeColorTheme.kind;
  return kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast
    ? 'dark'
    : 'light';
}

function csp(cspSource) {
  return [
    "default-src 'none'",
    `img-src ${cspSource} https: data: blob:`,
    `media-src ${cspSource} https: data: blob:`,
    `font-src ${cspSource} ${CDN_HOSTS} https://fonts.gstatic.com data:`,
    `style-src ${cspSource} 'unsafe-inline' ${CDN_HOSTS} https://fonts.googleapis.com`,
    `script-src ${cspSource} 'unsafe-inline' ${CDN_HOSTS}`,
    `connect-src ${cspSource} https:`,
    `worker-src blob: ${cspSource}`
  ].join('; ');
}

function buildHtml(context, doc, options) {
  const template = loadTemplate(context);
  const source = doc.getText();
  const title = detectTitle(source, doc);

  const css = template.css
    .replace('__PAGE_SIZE__', template.pageSize)
    .replace('__ORIENTATION__', template.orientation || '')
    .replace('__MARGIN__', template.margin);

  const replacements = {
    __LANG__: 'zh-CN',
    __THEME__: currentTheme(),
    __TITLE_HTML__: escapeHtml(title),
    __CSS__: css,
    __MD_JSON__: jsLiteral(source),
    __MD_TITLE_JSON__: jsLiteral(title),
    __BASE_JSON__: jsLiteral(options.base),
    __CDN_JSON__: jsLiteral(['npmmirror', 'unpkg', 'jsdelivr']),
    __AUTO_PRINT__: options.autoPrint ? 'true' : 'false',
    __PRINT_TOC__: options.autoPrint ? 'true' : 'false',
    __APP_JS__: template.js
  };

  const pattern = new RegExp(
    Object.keys(replacements)
      .sort((a, b) => b.length - a.length)
      .map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|'),
    'g'
  );

  let html = template.template.replace(pattern, (match) => replacements[match]);

  if (options.cspSource) {
    html = html.replace(
      '<meta charset="utf-8">',
      `<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${csp(options.cspSource)}">`
    );
    html = html.replace('</body>', `${bridgeScript}\n</body>`);
  }

  return html;
}

const bridgeScript = `<script>
(function () {
  var api = acquireVsCodeApi();
  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var anchor = target.closest('a[href]');
    if (anchor) {
      var href = anchor.getAttribute('href') || '';
      if (!href || href.charAt(0) === '#') return;
      event.preventDefault();
      event.stopPropagation();
      api.postMessage({ type: 'openLink', href: href });
      return;
    }
    var printBtn = target.closest('#print-btn');
    if (printBtn) {
      event.preventDefault();
      event.stopPropagation();
      api.postMessage({ type: 'print' });
    }
  }, true);
})();
</script>`;

function emptyPage() {
  return `<!doctype html><html lang="zh-CN"><body style="font-family:system-ui;padding:24px">
<p>没有可预览的 Markdown 文档。</p></body></html>`;
}

function openLink(href) {
  try {
    if (/^https?:|^mailto:/i.test(href)) {
      vscode.env.openExternal(vscode.Uri.parse(href));
      return;
    }
    const doc = findDocument();
    const dir = doc ? docDir(doc) : (vscode.workspace.workspaceFolders || [])[0]?.uri.fsPath;
    if (!dir) return;
    const target = vscode.Uri.file(path.resolve(dir, decodeURIComponent(href.split('#')[0])));
    vscode.commands.executeCommand('vscode.open', target);
  } catch (error) {
    vscode.window.showErrorMessage(`无法打开链接：${href}`);
  }
}

function openInBrowser(context, autoPrint) {
  const doc = vscode.window.activeTextEditor && isMarkdown(vscode.window.activeTextEditor.document)
    ? vscode.window.activeTextEditor.document
    : findDocument();
  if (!doc || !isMarkdown(doc)) {
    vscode.window.showWarningMessage('请先打开一个 Markdown 文件。');
    return;
  }

  const dir = docDir(doc);
  const html = buildHtml(context, doc, {
    base: pathToFileURL(dir).href.replace(/\/?$/, '/'),
    autoPrint: !!autoPrint,
    cspSource: null
  });

  const outDir = path.join(os.tmpdir(), 'markdown-blueprint');
  const name = path.basename(doc.fileName).replace(/\.(md|markdown|mdown|mkd)$/i, '');
  const file = path.join(outDir, `${name}.html`);

  try {
    fs.mkdirSync(outDir, { recursive: true });
    fs.writeFileSync(file, html, 'utf8');
  } catch (error) {
    vscode.window.showErrorMessage(`生成打印页面失败：${error.message}`);
    return;
  }

  launchFile(file).then((opened) => {
    if (opened) {
      vscode.window.setStatusBarMessage(
        autoPrint ? '已在浏览器打开，正在唤起打印…' : '已在浏览器打开预览',
        5000
      );
    } else {
      vscode.window.showWarningMessage(`无法自动打开浏览器，请手动打开：${file}`);
    }
  });
}

function launchFile(file) {
  const uri = vscode.Uri.file(file);
  const viaVscode = () => {
    try {
      vscode.env.openExternal(uri);
    } catch (error) {
      // 交给下面的提示处理
    }
    return false;
  };

  try {
    const { spawn } = require('child_process');
    let cmd;
    let args;
    if (process.platform === 'darwin') {
      cmd = 'open';
      args = [file];
    } else if (process.platform === 'win32') {
      cmd = 'cmd';
      args = ['/c', 'start', '', file];
    } else {
      cmd = 'xdg-open';
      args = [file];
    }
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', viaVscode);
    child.unref();
    return Promise.resolve(true);
  } catch (error) {
    return Promise.resolve(viaVscode());
  }
}

module.exports = { activate, deactivate };
