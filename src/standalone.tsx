import {createRoot} from 'react-dom/client';
import {Chrome} from './Chrome';
import css from './style.css';
import type {Page} from './prepare';

const style=document.createElement('style');
style.textContent=css;
document.head.append(style);
const page=JSON.parse(document.getElementById('page')!.textContent!) as Page;
createRoot(document.getElementById('root')!).render(<Chrome page={page}/>);
