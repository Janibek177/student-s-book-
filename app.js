const WORDS_URL = './vocabulary.json';
const TRANSLATE_URL = 'https://api.mymemory.translated.net/get';
const PLAYLIST_PAUSE_MS = 5000;
const WORDS_TO_TRANSLATE = new Map();
const ANSWERED_CORRECTLY = new Set();
const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'into',
  'is', 'it', 'of', 'on', 'or', 'someone', 'something', 'that', 'the', 'their',
  'them', 'there', 'these', 'this', 'to', 'up', 'with', 'you'
]);

const elements = {
  totalCount: document.querySelector('#total-count'),
  playlistToggle: document.querySelector('#playlist-toggle'),
  playlistIcon: document.querySelector('#playlist-icon'),
  playlistButtonLabel: document.querySelector('#playlist-button-label'),
  playlistCurrent: document.querySelector('#playlist-current'),
  playlistProgress: document.querySelector('#playlist-progress'),
  playlistProgressLabel: document.querySelector('#playlist-progress-label'),
  playlistStatus: document.querySelector('#playlist-status'),
  resultsCount: document.querySelector('#results-count'),
  search: document.querySelector('#search-input'),
  unitFilter: document.querySelector('#unit-filter'),
  wordList: document.querySelector('#word-list'),
  emptyState: document.querySelector('#empty-state'),
  detail: document.querySelector('#word-detail'),
  unit: document.querySelector('#detail-unit'),
  position: document.querySelector('#word-position'),
  word: document.querySelector('#detail-word'),
  definition: document.querySelector('#detail-definition'),
  translationUz: document.querySelector('#translation-uz'),
  translationRu: document.querySelector('#translation-ru'),
  translationError: document.querySelector('#translation-error'),
  speakWord: document.querySelector('#speak-word'),
  speakDefinition: document.querySelector('#speak-definition'),
  practiceButton: document.querySelector('#practice-button'),
  practicePanel: document.querySelector('#practice-panel'),
  recordAnswer: document.querySelector('#record-answer'),
  listenExample: document.querySelector('#listen-example'),
  answerForm: document.querySelector('#answer-form'),
  answerInput: document.querySelector('#spoken-answer'),
  answerStatus: document.querySelector('#answer-status'),
  scoreBadge: document.querySelector('#score-badge')
};

let words = [];
let selectedIndex = -1;
let visibleWords = [];
let recognition = null;
let isListening = false;
let playlistActive = false;
let playlistIndices = [];
let playlistPosition = 0;
let playlistToken = 0;
let playlistTimer = null;
let countdownTimer = null;

async function loadWords() {
  try {
    const response = await fetch(WORDS_URL);
    if (!response.ok) throw new Error(`Vocabulary request failed: ${response.status}`);
    words = await response.json();
  } catch (error) {
    console.error('Could not load vocabulary.', error);
    elements.resultsCount.textContent = 'Не удалось загрузить слова';
    elements.wordList.innerHTML = '<p class="no-results">Не удалось открыть список. Запусти сайт через локальный сервер.</p>';
    return;
  }

  elements.totalCount.textContent = words.length;
  populateUnits();
  updateWordList();
}

function populateUnits() {
  const units = [...new Set(words.map((entry) => entry.unit))];
  for (const unit of units) {
    const option = document.createElement('option');
    option.value = unit;
    option.textContent = unit;
    elements.unitFilter.append(option);
  }
}

function updateWordList() {
  const query = elements.search.value.trim().toLocaleLowerCase();
  const selectedUnit = elements.unitFilter.value;
  visibleWords = words
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => (selectedUnit === 'all' || entry.unit === selectedUnit)
      && (!query || `${entry.word} ${entry.definition} ${entry.unit}`.toLocaleLowerCase().includes(query)));

  elements.resultsCount.textContent = `${visibleWords.length} ${wordCount(visibleWords.length)}`;
  elements.wordList.replaceChildren();

  if (!visibleWords.length) {
    elements.wordList.innerHTML = '<p class="no-results">Ничего не найдено.<br>Попробуй другое слово или раздел.</p>';
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const { entry, index } of visibleWords) {
    const button = document.createElement('button');
    button.className = 'word-option';
    button.type = 'button';
    button.role = 'option';
    button.setAttribute('aria-selected', String(index === selectedIndex));
    button.dataset.index = index;

    const name = document.createElement('span');
    name.className = 'word-option-name';
    name.textContent = entry.word;
    const unit = document.createElement('span');
    unit.className = 'word-option-unit';
    unit.textContent = entry.unit.replace(/^Unit /, '');
    button.append(name, unit);
    fragment.append(button);
  }
  elements.wordList.append(fragment);

  if (!visibleWords.some(({ index }) => index === selectedIndex)) {
    selectWord(visibleWords[0].index);
  } else {
    updateWordListSelection();
  }
}

function wordCount(count) {
  const lastTwo = count % 100;
  const last = count % 10;
  if (lastTwo >= 11 && lastTwo <= 14) return 'слов';
  if (last === 1) return 'слово';
  if (last >= 2 && last <= 4) return 'слова';
  return 'слов';
}

function selectWord(index, loadTranslation = true) {
  selectedIndex = index;
  const entry = words[index];
  if (!entry) return;

  elements.emptyState.hidden = true;
  elements.detail.hidden = false;
  elements.unit.textContent = entry.unit;
  elements.position.textContent = `${index + 1} / ${words.length}`;
  elements.word.textContent = entry.word;
  elements.definition.textContent = entry.definition;
  elements.translationUz.textContent = loadTranslation ? 'Загрузка…' : '—';
  elements.translationRu.textContent = loadTranslation ? 'Загрузка…' : '—';
  elements.translationUz.classList.toggle('loading', loadTranslation);
  elements.translationRu.classList.toggle('loading', loadTranslation);
  elements.translationError.hidden = true;
  elements.answerInput.value = '';
  elements.answerStatus.textContent = '';
  elements.answerStatus.className = 'answer-status';
  stopRecognition();
  updateWordListSelection();
  if (loadTranslation) translateWord(entry.word);
}

function updateWordListSelection() {
  for (const option of elements.wordList.querySelectorAll('.word-option')) {
    option.setAttribute('aria-selected', String(Number(option.dataset.index) === selectedIndex));
  }
}

async function translateWord(word) {
  try {
    const [uzbek, russian] = await Promise.all([
      getTranslation(word, 'uz'),
      getTranslation(word, 'ru')
    ]);
    if (words[selectedIndex]?.word !== word) return;
    elements.translationUz.textContent = uzbek;
    elements.translationRu.textContent = russian;
    elements.translationUz.classList.remove('loading');
    elements.translationRu.classList.remove('loading');
  } catch (error) {
    console.error('Could not translate vocabulary word.', error);
    if (words[selectedIndex]?.word !== word) return;
    elements.translationUz.textContent = 'Недоступно';
    elements.translationRu.textContent = 'Недоступно';
    elements.translationUz.classList.remove('loading');
    elements.translationRu.classList.remove('loading');
    elements.translationError.textContent = 'Не удалось загрузить перевод. Проверь подключение к интернету и выбери слово снова.';
    elements.translationError.hidden = false;
  }
}

async function getTranslation(text, targetLanguage) {
  const key = `${targetLanguage}:${text}`;
  if (WORDS_TO_TRANSLATE.has(key)) return WORDS_TO_TRANSLATE.get(key);

  const parameters = new URLSearchParams({
    q: text,
    langpair: `en|${targetLanguage}`
  });
  const response = await fetch(`${TRANSLATE_URL}?${parameters}`);
  if (!response.ok) throw new Error(`Translation request failed: ${response.status}`);
  const result = await response.json();
  if (result.responseStatus !== 200) {
    throw new Error(`Translation service returned status ${result.responseStatus}.`);
  }
  const translation = result.responseData?.translatedText
    ?.replace(/&#39;|&#x27;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;/gi, ' ')
    .trim();
  if (!translation) throw new Error('Translation response was empty.');
  WORDS_TO_TRANSLATE.set(key, translation);
  return translation;
}

function speak(text, rate) {
  if (!('speechSynthesis' in window)) {
    elements.translationError.textContent = 'Озвучка не поддерживается этим браузером.';
    elements.translationError.hidden = false;
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = rate;
  window.speechSynthesis.speak(utterance);
}

function updatePlaylistControls() {
  elements.playlistToggle.setAttribute('aria-pressed', String(playlistActive));
  elements.playlistIcon.textContent = playlistActive ? '■' : '▶';
  elements.playlistButtonLabel.textContent = playlistActive ? 'Остановить' : 'Слушать слова';
}

function stopPlaylist(status = 'Прослушивание остановлено.') {
  if (playlistTimer !== null) window.clearTimeout(playlistTimer);
  if (countdownTimer !== null) window.clearInterval(countdownTimer);
  playlistTimer = null;
  countdownTimer = null;
  playlistActive = false;
  playlistToken += 1;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  updatePlaylistControls();
  elements.playlistStatus.textContent = status;
}

function speakPlaylistPart(text, token, onEnd) {
  if (!playlistActive || token !== playlistToken) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US';
  utterance.rate = 0.9;
  utterance.onend = onEnd;
  utterance.onerror = (event) => {
    if (!playlistActive || token !== playlistToken) return;
    stopPlaylist(`Не удалось озвучить текст (${event.error}). Попробуй ещё раз.`);
  };
  window.speechSynthesis.speak(utterance);
}

function playPlaylistEntry(token) {
  if (!playlistActive || token !== playlistToken) return;
  if (playlistPosition >= playlistIndices.length) {
    stopPlaylist('Все слова прослушаны. Нажми кнопку, чтобы начать сначала.');
    elements.playlistCurrent.textContent = 'Список завершён';
    elements.playlistProgress.value = elements.playlistProgress.max;
    elements.playlistProgressLabel.textContent = `${playlistIndices.length} / ${playlistIndices.length}`;
    return;
  }

  const index = playlistIndices[playlistPosition];
  const entry = words[index];
  selectWord(index, false);
  elements.playlistProgress.max = playlistIndices.length;
  elements.playlistProgress.value = playlistPosition;
  elements.playlistProgressLabel.textContent = `${playlistPosition + 1} / ${playlistIndices.length}`;
  elements.playlistCurrent.textContent = entry.word;
  elements.playlistStatus.textContent = `Слушай слово ${playlistPosition + 1} из ${playlistIndices.length}.`;

  speakPlaylistPart(entry.word, token, () => {
    if (!playlistActive || token !== playlistToken) return;
    elements.playlistStatus.textContent = 'Теперь слушай определение.';
    speakPlaylistPart(entry.definition, token, () => {
      if (!playlistActive || token !== playlistToken) return;
      let secondsLeft = PLAYLIST_PAUSE_MS / 1000;
      elements.playlistStatus.textContent = `Пауза — следующее слово через ${secondsLeft} секунд.`;
      countdownTimer = window.setInterval(() => {
        secondsLeft -= 1;
        if (secondsLeft > 0) {
          elements.playlistStatus.textContent = `Пауза — следующее слово через ${secondsLeft} секунд.`;
        }
      }, 1000);
      playlistTimer = window.setTimeout(() => {
        if (countdownTimer !== null) window.clearInterval(countdownTimer);
        countdownTimer = null;
        playlistTimer = null;
        playlistPosition += 1;
        playPlaylistEntry(token);
      }, PLAYLIST_PAUSE_MS);
    });
  });
}

function startPlaylist() {
  if (!('speechSynthesis' in window)) {
    elements.playlistStatus.textContent = 'Озвучка не поддерживается этим браузером.';
    return;
  }
  if (!visibleWords.length) {
    elements.playlistStatus.textContent = 'Нет слов для прослушивания. Измени поиск или раздел.';
    return;
  }

  stopPlaylist('');
  playlistIndices = visibleWords.map(({ index }) => index);
  const selectedPosition = playlistIndices.indexOf(selectedIndex);
  playlistPosition = selectedPosition >= 0 ? selectedPosition : 0;
  playlistActive = true;
  const token = playlistToken;
  updatePlaylistControls();
  playPlaylistEntry(token);
}

function togglePractice() {
  if (selectedIndex === -1 && words.length) selectWord(0);
  elements.practicePanel.hidden = !elements.practicePanel.hidden;
  if (!elements.practicePanel.hidden) {
    elements.practicePanel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    elements.answerInput.focus({ preventScroll: true });
  } else {
    stopRecognition();
  }
}

function getContentWords(text) {
  return text.toLocaleLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .split(/\s+/)
    .map((token) => token.replace(/^['-]+|['-]+$/g, ''))
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function checkAnswer(answer) {
  const expectedTokens = [...new Set(getContentWords(words[selectedIndex].definition))];
  const answerTokens = new Set(getContentWords(answer));
  const matches = expectedTokens.filter((token) => answerTokens.has(token)).length;
  const score = expectedTokens.length ? matches / expectedTokens.length : 0;
  const passed = matches >= Math.min(2, expectedTokens.length) && score >= 0.45;

  elements.answerStatus.className = `answer-status ${passed ? 'is-correct' : 'is-incorrect'}`;
  elements.answerStatus.textContent = passed
    ? `Хорошо! Совпало ключевых слов: ${matches}. ${words[selectedIndex].definition}`
    : `Пока мало совпадений (${matches}). Пример: ${words[selectedIndex].definition}`;
  if (passed) {
    ANSWERED_CORRECTLY.add(selectedIndex);
    elements.scoreBadge.textContent = `${ANSWERED_CORRECTLY.size} верно`;
  }
}

function startVoiceAnswer() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    elements.answerStatus.className = 'answer-status is-incorrect';
    elements.answerStatus.textContent = 'Голосовой ввод недоступен в этом браузере. Введи ответ в поле ниже.';
    return;
  }
  stopRecognition();
  recognition = new SpeechRecognition();
  recognition.lang = 'en-US';
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
  recognition.onstart = () => {
    isListening = true;
    elements.recordAnswer.setAttribute('aria-pressed', 'true');
    elements.recordAnswer.innerHTML = '<span aria-hidden="true">●</span> Слушаю…';
    elements.answerStatus.className = 'answer-status';
    elements.answerStatus.textContent = 'Говори по-английски, когда появится запрос на доступ к микрофону.';
  };
  recognition.onresult = (event) => {
    const transcript = event.results[0][0].transcript;
    elements.answerInput.value = transcript;
    checkAnswer(transcript);
  };
  recognition.onerror = (event) => {
    elements.answerStatus.className = 'answer-status is-incorrect';
    elements.answerStatus.textContent = event.error === 'not-allowed'
      ? 'Нет доступа к микрофону. Разреши его в браузере или напиши ответ.'
      : `Не удалось распознать речь (${event.error}). Попробуй ещё раз или напиши ответ.`;
  };
  recognition.onend = () => {
    isListening = false;
    elements.recordAnswer.setAttribute('aria-pressed', 'false');
    elements.recordAnswer.innerHTML = '<span aria-hidden="true">●</span> Ответить голосом';
  };
  recognition.start();
}

function stopRecognition() {
  if (recognition && isListening) recognition.stop();
  recognition = null;
  isListening = false;
  elements.recordAnswer.setAttribute('aria-pressed', 'false');
  elements.recordAnswer.innerHTML = '<span aria-hidden="true">●</span> Ответить голосом';
}

elements.search.addEventListener('input', () => {
  if (playlistActive) stopPlaylist('Поиск изменён — прослушивание остановлено.');
  updateWordList();
});
elements.unitFilter.addEventListener('change', () => {
  if (playlistActive) stopPlaylist('Раздел изменён — прослушивание остановлено.');
  updateWordList();
});
elements.wordList.addEventListener('click', (event) => {
  const button = event.target.closest('.word-option');
  if (button) {
    if (playlistActive) stopPlaylist('Выбрано другое слово — прослушивание остановлено.');
    selectWord(Number(button.dataset.index));
  }
});
elements.speakWord.addEventListener('click', () => {
  if (playlistActive) stopPlaylist();
  speak(words[selectedIndex]?.word ?? '', 0.88);
});
elements.speakDefinition.addEventListener('click', () => {
  if (playlistActive) stopPlaylist();
  speak(words[selectedIndex]?.definition ?? '', 0.9);
});
elements.playlistToggle.addEventListener('click', () => {
  if (playlistActive) {
    stopPlaylist();
    return;
  }
  startPlaylist();
});
elements.practiceButton.addEventListener('click', togglePractice);
elements.recordAnswer.addEventListener('click', () => {
  if (isListening) {
    stopRecognition();
    return;
  }
  startVoiceAnswer();
});
elements.listenExample.addEventListener('click', () => {
  if (playlistActive) stopPlaylist();
  speak(words[selectedIndex]?.definition ?? '', 0.9);
});
elements.answerForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const answer = elements.answerInput.value.trim();
  if (!answer || selectedIndex < 0) {
    elements.answerStatus.className = 'answer-status is-incorrect';
    elements.answerStatus.textContent = 'Сначала произнеси или напиши определение.';
    return;
  }
  checkAnswer(answer);
});
document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
    event.preventDefault();
    elements.search.focus();
  }
  if (event.key === 'Escape') elements.search.blur();
});

loadWords();
