import test from 'node:test';
import assert from 'node:assert/strict';
import {access,readFile,readdir} from 'node:fs/promises';
import {CUSTOM_THEME_DEFAULTS,THEME_ACCENTS,THEME_SETTINGS_KEY,normalizeThemeSettings} from '../theme.js';

const root=new URL('../',import.meta.url);
const [html,app,mainCss,componentCss,head,theme]=await Promise.all(['index.html','app.js','style.css','ui-components.css','theme-head.js','theme.js'].map(file=>readFile(new URL(file,root),'utf8')));
const css=mainCss+'\n'+componentCss;

function declarations(selector,source=css){
 const escaped=selector.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const match=source.match(new RegExp(escaped+'\\s*\\{([^}]+)\\}'));
 assert.ok(match,`Missing stylesheet rule for ${selector}`);
 return match[1];
}

test('Obsidian is the default and both configurable themes are exposed symmetrically',()=>{
 assert.match(html,/<html lang="ru" data-theme="obsidian">/);
 assert.match(theme,/storage\.getItem\(THEME_KEY\)\|\|'obsidian'/);
 assert.match(app,/setupTheme\(\)/);
 assert.deepEqual([...html.matchAll(/class="theme-select" data-theme="([^"]+)"/g)].map(match=>match[1]),['obsidian','quartz','violet','midnight','forest','light']);
 assert.equal((html.match(/data-theme-settings=/g)||[]).length,2);
 assert.equal((html.match(/data-glow aria-label=/g)||[]).length,2);
 assert.equal((html.match(/>По умолчанию<\/button>/g)||[]).length,2);
 assert.match(declarations(':root[data-theme=obsidian]'),/--bg:\s*#080808/);
 assert.match(css,/:root\[data-theme=quartz\]/);
});

test('custom accent and glow settings are validated and persisted locally',()=>{
 assert.equal(THEME_ACCENTS.length,12);
 assert.equal(new Set(THEME_ACCENTS).size,12);
 assert.equal(THEME_ACCENTS[0],'#fb7185');
 assert.equal(THEME_SETTINGS_KEY,'potok-theme-customization');
 assert.deepEqual(normalizeThemeSettings({obsidian:{accent:'#38bdf8',glow:0},quartz:{accent:'bad',glow:11}}),{
  obsidian:{accent:'#38bdf8',glow:0},quartz:CUSTOM_THEME_DEFAULTS.quartz
 });
 assert.match(theme,/storage\.setItem\(THEME_SETTINGS_KEY,JSON\.stringify\(customThemeSettings\)\)/);
 assert.match(css,/background:[^;}]*var\(--glow\)/);
});

test('theme settings and range tracks retain usable geometry alongside compact mobile actions',()=>{
 const settings=declarations('.theme-settings-button');
 for(const property of [/place-items:\s*center/,/width:\s*34px/,/height:\s*34px/,/padding:\s*0/])assert.match(settings,property);
 const track=declarations('.glow-control input[type=range]::-webkit-slider-runnable-track');
 assert.match(track,/height:\s*6px/);
 assert.match(track,/border-radius:\s*99px/);
 const mobileCss=mainCss.slice(mainCss.indexOf('@media (max-width:650px)'));
 const action=declarations('.add-income',mobileCss);
 for(const property of [/width:\s*48px/,/min-height:\s*48px/,/padding:\s*0/])assert.match(action,property);
 assert.match(html,/<button[^>]+id="quick-add"[^>]*>[\s\S]*?<span>Добавить доход<\/span>/);
 assert.match(declarations('.add-income span',mobileCss),/display:\s*none/);
});

test('head branding synchronizes theme color, favicon, Apple icon, and manifest',()=>{
 assert.match(html,/manifest-src 'self'/);
 assert.match(head,/meta\[name="theme-color"\]/);
 assert.match(head,/data:image\/svg\+xml/);
 assert.match(head,/manifests\/\$\{key\}\.webmanifest\?v=2/);
 assert.match(head,/icons\/themes\/\$\{key\}-apple\.png\?v=1/);
 assert.match(theme,/potok-theme-change/);
});

test('every selectable theme and accent has stable install assets',async()=>{
 const files=(await readdir(new URL('manifests/',root))).filter(file=>file.endsWith('.webmanifest'));
 assert.equal(files.length,28);
 for(const file of files){
  const manifest=JSON.parse(await readFile(new URL(`manifests/${file}`,root),'utf8'));
  assert.equal(manifest.id,'/income-dashboard/');
  assert.equal(manifest.start_url,'/income-dashboard/');
  assert.equal(manifest.scope,'/income-dashboard/');
  assert.equal(manifest.icons.length,3);
  for(const icon of manifest.icons)await access(new URL(`manifests/${icon.src.split('?')[0]}`,root));
  await access(new URL(`icons/themes/${file.replace('.webmanifest','')}-apple.png`,root));
 }
});
