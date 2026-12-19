import './style.css';
import { showUpload } from './screens/upload.js';
import { showList } from './screens/list.js';
import { groupWalls } from './walls.js';

const root = document.getElementById('app');

function start() {
  showUpload(root, (fileName, model) => {
    const state = { fileName, model, groups: groupWalls(model.walls) };
    showList(root, state, start);
  });
}

start();
