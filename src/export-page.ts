import script from 'virtual:viewer';
import type {Page} from './prepare';
import {download} from './projects';

export function exportPage(page: Page) {
  const payload = JSON.stringify(page).replace(/</g, '\\u003c');
  const html = '<!doctype html><html lang="es"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>Lienzo · Apuntes compartidos</title><div id="root"></div>' +
    '<script type="application/json" id="page">' + payload + '</script>' +
    '<script>' + script.replace(/<(?=\/script)/gi, '<\\') + '</script></html>';
  download(new Blob([html], {type:'text/html;charset=utf-8'}), page.title, '.html');
}
