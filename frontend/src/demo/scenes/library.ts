import type { Scene } from '../scenePlayer/playScene';
import { addBook } from './addBook';
import { importManuscript } from './importManuscript';
import { voiceFromSamples } from './voiceFromSamples';
import { cloudVoice } from './cloudVoice';
import { testAndTag } from './testAndTag';
import { chooseVoices } from './chooseVoices';
import { castChapter } from './castChapter';
import { renderChapter } from './renderChapter';
import { queueControl } from './queueControl';
import { fixLine } from './fixLine';
import { failedLine } from './failedLine';
import { pronunciation } from './pronunciation';
import { publish } from './publish';
import { addEngine } from './addEngine';

/** In the order of the approved list. */
export const scenes: Scene[] = [
  addBook,
  importManuscript,
  voiceFromSamples,
  cloudVoice,
  testAndTag,
  chooseVoices,
  castChapter,
  renderChapter,
  queueControl,
  fixLine,
  failedLine,
  pronunciation,
  publish,
  addEngine,
];
