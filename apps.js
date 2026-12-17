//time element (clock)
function updateTime() {
    const now = new Date();
    const dateText = document.querySelector("#dateElement");
    const timeText = document.querySelector("#timeElement");

    const date = now.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric"
    });

    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");

    dateText.textContent = date;
    timeText.textContent = `${hours}:${minutes}`;
}

setInterval(updateTime, 1000);
updateTime();

// Pomodoro countdown
const countdownTimer = document.getElementById("countdownTimer");
const button = document.getElementById("bigButton");
const resetButton = document.getElementById("resetButton");
const progressBar = document.getElementById("progressBar");
const timerStatus = document.getElementById("timerStatus");
const sessionCountText = document.getElementById("sessionCount");
const dailyFactText = document.getElementById("dailyFactText");
const dailyFactSource = document.getElementById("dailyFactSource");
const modeButtons = document.querySelectorAll(".modeButton");
const whiteNoiseAudio = document.getElementById("whiteNoiseAudio");
const brownNoiseAudio = document.getElementById("brownNoiseAudio");
const pinkNoiseAudio = document.getElementById("pinkNoiseAudio");
const rainSoundAudio = document.getElementById("rainSoundAudio");
const birdSoundAudio = document.getElementById("birdSoundAudio");
const keyboardSoundAudio = document.getElementById("keyboardSoundAudio");
const timerCompleteAudio = document.getElementById("timerCompleteAudio");
const soundButtons = document.querySelectorAll(".sound-button");
const volumeSliders = document.querySelectorAll(".volumeSlider");
const streakCount = document.getElementById("streakCount");
const bestStreakCount = document.getElementById("bestStreakCount");
const totalSessionsCount = document.getElementById("totalSessionsCount");
const todaySessionsCount = document.getElementById("todaySessionsCount");
const focusDurationInput = document.getElementById("focusDuration");
const shortBreakDurationInput = document.getElementById("shortBreakDuration");
const longBreakDurationInput = document.getElementById("longBreakDuration");
const settingsButton = document.getElementById("settingsButton");
const statsButton = document.getElementById("statsButton");
const customButton = document.getElementById("customButton");
const backgroundButtons = document.querySelectorAll(".backgroundButton");



const soundAudios = {
    white: whiteNoiseAudio,
    brown: brownNoiseAudio,
    pink: pinkNoiseAudio,
    rain: rainSoundAudio,
    birds: birdSoundAudio,
    keyboard: keyboardSoundAudio
};

const backgrounds = {
    space: "url(https://wallpapercave.com/wp/wp14437838.jpg)",
    mountains: "url(https://images.wallpaperscraft.com/image/single/mountains_peaks_dusk_168351_3840x2400.jpg)",
    lake: "url(https://4kwallpapers.com/images/wallpapers/sunset-lake-purple-pink-sky-scenery-8k-3840x2160-92.jpg)",
    cybercity: "url(https://plus.unsplash.com/premium_photo-1733259750830-4cc0bd8d3979?fm=jpg&q=60&w=3000&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8NXx8cHVycGxlJTIwY2l0eXxlbnwwfHwwfHx8MA%3D%3D)",
    forest: "url(https://images.wallpapersden.com/image/download/purple-winter-forest_bGpmbGqUmZqaraWkpJRmbmdlrWZlbWU.jpg)",
    "night city": "url(https://images8.alphacoders.com/138/thumb-1920-1389287.jpg)"
};

const backgroundStorageKey = "pomodoroBackground";

const modes = {
    focus: { label: "Focus", seconds: focusDurationInput.value * 60, ready: "Ready to focus" },
    shortBreak: { label: "Short break", seconds: shortBreakDurationInput.value * 60, ready: "Ready for a short break" },
    longBreak: { label: "Long break", seconds: longBreakDurationInput.value * 60, ready: "Ready for a long break" }
};

let currentMode = "focus";
let totalSeconds = modes[currentMode].seconds;
let countdown = totalSeconds;
const progressStorageKey = "pomodoroProgress";
let progress = loadProgress();
let isRunning = false;
let timer = null;

function applyBackground(backgroundName) {
    const background = backgrounds[backgroundName] ? backgroundName : "space";
    document.body.style.backgroundImage = backgrounds[background];
    backgroundButtons.forEach((backgroundButton) => {
        const isActive = backgroundButton.dataset.background === background;
        backgroundButton.classList.toggle("active", isActive);
        backgroundButton.setAttribute("aria-pressed", String(isActive));
    });
    localStorage.setItem(backgroundStorageKey, background);
}

function getDateKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function loadProgress() {
    try {
        const savedProgress = JSON.parse(localStorage.getItem(progressStorageKey));
        return {
            totalSessions: Number(savedProgress?.totalSessions) || 0,
            currentStreak: Number(savedProgress?.currentStreak) || 0,
            bestStreak: Number(savedProgress?.bestStreak) || 0,
            lastSessionDate: savedProgress?.lastSessionDate || "",
            dailySessions: savedProgress?.dailySessions || {}
        };
    } catch {
        return { totalSessions: 0, currentStreak: 0, bestStreak: 0, lastSessionDate: "", dailySessions: {} };
    }
}

function saveProgress() {
    localStorage.setItem(progressStorageKey, JSON.stringify(progress));
}

function updateProgressDisplay() {
    const today = getDateKey();
    streakCount.textContent = progress.currentStreak;
    bestStreakCount.textContent = progress.bestStreak;
    totalSessionsCount.textContent = progress.totalSessions;
    todaySessionsCount.textContent = progress.dailySessions[today] || 0;
    sessionCountText.textContent = `${progress.totalSessions} focus session${progress.totalSessions === 1 ? "" : "s"} completed`;
}

async function loadDailyFact() {
    try {
        const response = await fetch("https://uselessfacts.jsph.pl/api/v2/facts/today");
        if (!response.ok) {
            throw new Error(`Fact request failed with status ${response.status}`);
        }

        const fact = await response.json();
        dailyFactText.textContent = fact.text || "Today's fact could not be loaded.";

        if (fact.source_url) {
            dailyFactSource.href = fact.source_url;
            dailyFactSource.hidden = false;
        }
    } catch {
        dailyFactText.textContent = "Today's fact is unavailable right now.";
    }
}

function recordFocusSession() {
    const today = getDateKey();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = getDateKey(yesterday);

    progress.totalSessions += 1;
    progress.dailySessions[today] = (progress.dailySessions[today] || 0) + 1;
    progress.currentStreak = progress.lastSessionDate === yesterdayKey
        ? progress.currentStreak + 1
        : progress.lastSessionDate === today
            ? progress.currentStreak
            : 1;
    progress.bestStreak = Math.max(progress.bestStreak, progress.currentStreak);
    progress.lastSessionDate = today;
    saveProgress();
    updateProgressDisplay();
}

function formatCountdown(totalSecondsLeft) {
    const minutes = String(Math.floor(totalSecondsLeft / 60)).padStart(2, "0");
    const seconds = String(totalSecondsLeft % 60).padStart(2, "0");
    return `${minutes}:${seconds}`;
}

function pauseCountdown() {
    if (!isRunning) {
        return;
    }

    clearInterval(timer);
    timer = null;
    isRunning = false;
    button.textContent = "Resume";
    timerStatus.textContent = "Paused";
}

function renderTimer() {
    countdownTimer.textContent = formatCountdown(countdown);
    progressBar.style.width = `${(countdown / totalSeconds) * 100}%`;
    document.title = `${formatCountdown(countdown)} - ${modes[currentMode].label}`;
}

function selectMode(modeName) {
    if (isRunning || !modes[modeName]) {
        return;
    }

    currentMode = modeName;
    totalSeconds = modes[currentMode].seconds;
    countdown = totalSeconds;
    modeButtons.forEach((modeButton) => {
        const isActive = modeButton.dataset.mode === currentMode;
        modeButton.classList.toggle("active", isActive);
        modeButton.setAttribute("aria-pressed", String(isActive));
    });
    button.textContent = "Start";
    timerStatus.textContent = modes[currentMode].ready;
    renderTimer();
}

function finishCountdown() {
    clearInterval(timer);
    timer = null;
    isRunning = false;

    timerCompleteAudio.currentTime = 0;
    timerCompleteAudio.play().catch(() => {});

    if (currentMode === "focus") {
        recordFocusSession();
    }

    const nextMode = currentMode === "focus"
        ? progress.totalSessions % 4 === 0 ? "longBreak" : "shortBreak"
        : "focus";
    currentMode = nextMode;
    totalSeconds = modes[currentMode].seconds;
    countdown = totalSeconds;
    modeButtons.forEach((modeButton) => {
        const isActive = modeButton.dataset.mode === currentMode;
        modeButton.classList.toggle("active", isActive);
        modeButton.setAttribute("aria-pressed", String(isActive));
    });
    button.textContent = "Start";
    timerStatus.textContent = `${modes[currentMode].label} ready`;
    renderTimer();
}

function startCountdown() {
    if (isRunning) {
        pauseCountdown();
        return;
    }

    if (countdown === 0) {
        countdown = totalSeconds;
        renderTimer();
    }

    isRunning = true;
    button.textContent = "Pause";
    timerStatus.textContent = `${modes[currentMode].label} in progress`;

    timer = setInterval(() => {
        if (countdown > 0) {
            countdown -= 1;
            renderTimer();
        } else {
            finishCountdown();
        }
    }, 1000);
}

function resetCountdown() {
    clearInterval(timer);
    timer = null;
    isRunning = false;
    countdown = totalSeconds;
    button.textContent = "Start";
    timerStatus.textContent = modes[currentMode].ready;
    renderTimer();
}

modeButtons.forEach((modeButton) => {
    modeButton.setAttribute("aria-pressed", String(modeButton.classList.contains("active")));
    modeButton.addEventListener("click", () => selectMode(modeButton.dataset.mode));
});

renderTimer();
updateProgressDisplay();
loadDailyFact();
button.addEventListener("click", startCountdown);
resetButton.addEventListener("click", resetCountdown);

function setupExpandablePanel(buttonElement, panelClass) {
    const panel = buttonElement.parentElement.querySelector(`.${panelClass}`);
    const closeButton = panel.querySelector(".windowCloseButton");
    panel.hidden = true;

    buttonElement.addEventListener("click", () => {
        const isExpanded = buttonElement.getAttribute("aria-expanded") === "true";
        buttonElement.setAttribute("aria-expanded", String(!isExpanded));
        panel.hidden = isExpanded;
    });

    closeButton.addEventListener("click", () => {
        buttonElement.setAttribute("aria-expanded", "false");
        panel.hidden = true;
    });
}

setupExpandablePanel(settingsButton, "settingsMenu");
setupExpandablePanel(statsButton, "statsMenu");
setupExpandablePanel(customButton, "customMenu");

document.querySelector(".soundControls").querySelector(".windowCloseButton").addEventListener("click", () => {
    document.querySelector(".soundControls").open = false;
});

backgroundButtons.forEach((backgroundButton) => {
    backgroundButton.addEventListener("click", () => {
        applyBackground(backgroundButton.dataset.background);
    });
});

applyBackground(localStorage.getItem(backgroundStorageKey) || "space");

soundButtons.forEach((soundButton) => {
    soundButton.addEventListener("click", async () => {
        const audio = soundAudios[soundButton.dataset.sound];

        if (audio.paused) {
            try {
                await audio.play();
                soundButton.textContent = "Pause";
                soundButton.setAttribute("aria-pressed", "true");
            } catch {
                soundButton.textContent = "Play";
            }
            return;
        }

        audio.pause();
        soundButton.textContent = "Play";
        soundButton.setAttribute("aria-pressed", "false");
    });
});

volumeSliders.forEach((volumeSlider) => {
    const audio = soundAudios[volumeSlider.dataset.sound];
    audio.volume = Number(volumeSlider.value);

    volumeSlider.addEventListener("input", () => {
        audio.volume = Number(volumeSlider.value);
    });
});

const blockList = document.getElementById('block-list');
const dailyTotalEl = document.getElementById('daily-study-total');
const notifBtn = document.getElementById('notif-btn');
const notifDropdown = document.getElementById('notif-dropdown');
const notifDot = document.getElementById('notif-dot');

const STORAGE_KEY = 'pomodoro_todo_state_v2';
let totalSecondsToday = 0;
let lastSavedDate = new Date().toDateString();
let stopwatchInterval = null;

// Format seconds into "1h 24m" (or shows seconds when actively ticking)
function formatStudyTime(seconds, showSeconds = false) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (showSeconds) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

function updateStudyDisplay(isRunning = false) {
  dailyTotalEl.textContent = formatStudyTime(totalSecondsToday, isRunning);
}

// Check if midnight (12:00 AM) has passed -> reset daily seconds & delete completed tasks
function checkMidnightReset(blocks) {
  const todayStr = new Date().toDateString();
  if (lastSavedDate !== todayStr) {
    lastSavedDate = todayStr;
    totalSecondsToday = 0;
    // Keep headings and uncompleted tasks; remove completed tasks
    return blocks.filter((b) => b.isHeading || !b.completed);
  }
  return blocks;
}

function saveState() {
  const blocks = Array.from(blockList.children).map((row) => ({
    text: row.querySelector('.block-input').value,
    isHeading: row.classList.contains('is-heading'),
    completed: row.classList.contains('completed'),
    isPrivate: row.classList.contains('is-private'),
    isActive: Boolean(row.querySelector('.active-toggle input')?.checked)
  }));

  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      date: lastSavedDate,
      totalSecondsToday,
      blocks
    })
  );
}

// Start or stop the live stopwatch based on whether any task toggle is ON
function syncStopwatch() {
  const anyActive = Boolean(blockList.querySelector('.active-toggle input:checked'));

  if (anyActive && !stopwatchInterval) {
    updateStudyDisplay(true);
    stopwatchInterval = setInterval(() => {
      // Handle crossing 12:00 AM while actively studying
      const todayStr = new Date().toDateString();
      if (lastSavedDate !== todayStr) {
        lastSavedDate = todayStr;
        totalSecondsToday = 0;
        Array.from(blockList.querySelectorAll('.block-row.completed')).forEach((r) => r.remove());
      }
      totalSecondsToday += 1;
      updateStudyDisplay(true);
      saveState();
    }, 1000);
  } else if (!anyActive && stopwatchInterval) {
    clearInterval(stopwatchInterval);
    stopwatchInterval = null;
    updateStudyDisplay(false);
    saveState();
  }
}

// Toggle notifications dropdown
notifBtn.addEventListener('click', () => {
  notifDropdown.hidden = !notifDropdown.hidden;
  if (!notifDropdown.hidden) notifDot.hidden = true;
});

function createBlock({ text = '', isHeading = false, isPrivate = false, isActive = false, completed = false } = {}) {
  const row = document.createElement('div');
  row.className = 'block-row';
  if (isHeading) row.classList.add('is-heading');
  if (completed) row.classList.add('completed');
  if (isPrivate) row.classList.add('is-private');
  if (isActive) row.classList.add('is-active');

  if (!isHeading) {
    const checkbox = document.createElement('button');
    checkbox.type = 'button';
    checkbox.className = 'checkbox';
    checkbox.addEventListener('click', () => {
      row.classList.toggle('completed');
      if (row.classList.contains('completed')) {
        row.classList.remove('is-active');
        const toggle = row.querySelector('.active-toggle input');
        if (toggle) toggle.checked = false;
        syncStopwatch();
      }
      saveState();
    });
    row.appendChild(checkbox);
  }

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'block-input';
  input.value = text;
  input.placeholder = isHeading ? 'Heading...' : "Today's to-do's...";
  input.addEventListener('input', saveState);
  row.appendChild(input);

  if (!isHeading) {
    const eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = 'privacy-eye-btn';
    const eyeSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7"></path><circle cx="12" cy="12" r="3"></circle></svg>';
    const privateEyeSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.58 10.58a2 2 0 0 0 2.83 2.83"></path><path d="M16.68 16.68A10.94 10.94 0 0 1 12 17.5c-5.5 0-9-5.5-9-5.5a15.6 15.6 0 0 1 4.1-4.9"></path><path d="M9.88 5.2A10.8 10.8 0 0 1 12 5c5.5 0 9 7 9 7a15.6 15.6 0 0 1-2.1 3"></path><path d="m3 3 18 18"></path></svg>';
    const updateEyeIcon = () => {
      eyeBtn.innerHTML = row.classList.contains('is-private') ? privateEyeSvg : eyeSvg;
    };
    updateEyeIcon();
    eyeBtn.addEventListener('click', () => {
      row.classList.toggle('is-private');
      updateEyeIcon();
      saveState();
    });

    const label = document.createElement('label');
    label.className = 'active-toggle';
    const toggleInput = document.createElement('input');
    toggleInput.type = 'checkbox';
    toggleInput.checked = isActive;

    const track = document.createElement('span');
    track.className = 'toggle-track';
    const thumb = document.createElement('span');
    thumb.className = 'toggle-thumb';
    track.appendChild(thumb);

    toggleInput.addEventListener('change', () => {
      // Turn off other active tasks so only one stopwatch task runs at a time
      if (toggleInput.checked) {
        blockList.querySelectorAll('.block-row').forEach((otherRow) => {
          if (otherRow !== row) {
            otherRow.classList.remove('is-active');
            const otherToggle = otherRow.querySelector('.active-toggle input');
            if (otherToggle) otherToggle.checked = false;
          }
        });
      }
      row.classList.toggle('is-active', toggleInput.checked);
      syncStopwatch();
      saveState();
    });

    label.append(toggleInput, track);
    row.append(eyeBtn, label);
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const newBlock = createBlock({ isHeading: false });
      row.after(newBlock);
      newBlock.querySelector('.block-input').focus();
      saveState();
    }
    if (e.key === 'Backspace' && input.selectionStart === 0 && input.selectionEnd === 0) {
      e.preventDefault();
      if (!row.classList.contains('is-heading')) {
        const headingBlock = createBlock({ text: input.value, isHeading: true });
        row.replaceWith(headingBlock);
        headingBlock.querySelector('.block-input').focus();
        syncStopwatch();
        saveState();
      } else if (input.value === '' && blockList.children.length > 1) {
        const prevRow = row.previousElementSibling;
        row.remove();
        if (prevRow) prevRow.querySelector('.block-input').focus();
        saveState();
      }
    }
  });

  return row;
}

function loadState() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      lastSavedDate = parsed.date || new Date().toDateString();
      totalSecondsToday = parsed.totalSecondsToday || 0;
      const validBlocks = checkMidnightReset(parsed.blocks || []);

      if (validBlocks.length > 0) {
        validBlocks.forEach((b) => blockList.appendChild(createBlock(b)));
        updateStudyDisplay(false);
        syncStopwatch();
        saveState();
        return;
      }
    } catch (e) {
      console.error(e);
    }
  }
  blockList.appendChild(createBlock());
  updateStudyDisplay(false);
}

loadState();
// --- CAROUSEL SWIPE & TAB TOGGLE ---
const carouselViewport = document.getElementById('carouselViewport');
const carouselTabs = document.querySelectorAll('.carouselTab');

carouselTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
        const slideIndex = Number(tab.dataset.slide);
        carouselViewport.scrollTo({
            left: slideIndex * carouselViewport.clientWidth,
            behavior: 'smooth'
        });
    });
});

// Sync active pill button when swiping horizontally on trackpad
carouselViewport.addEventListener('scroll', () => {
    const activeIndex = Math.round(carouselViewport.scrollLeft / carouselViewport.clientWidth);
    carouselTabs.forEach((tab, idx) => {
        tab.classList.toggle('active', idx === activeIndex);
    });
});

// --- COURSE & SELF-STUDY GRADE TRACKER ---
const COURSES_STORAGE_KEY = 'pomodoro_courses_v1';
const openAddCourseBtn = document.getElementById('openAddCourseBtn');
const addCourseForm = document.getElementById('addCourseForm');
const courseNameInput = document.getElementById('courseNameInput');
const isSelfStudyInput = document.getElementById('isSelfStudyInput');
const coursesContainer = document.getElementById('coursesContainer');

let courses = JSON.parse(localStorage.getItem(COURSES_STORAGE_KEY)) || [
    {
        id: 1,
        name: 'IB Math AA',
        isSelfStudy: false,
        items: [
            { id: 101, title: 'Calculus Quiz 1', weight: 15, grade: 92, status: 'Completed', dueDate: '' },
            { id: 102, title: 'Vectors Test', weight: 25, grade: null, status: 'Upcoming', dueDate: '2026-12-22' }
        ]
    },
    {
        id: 2,
        name: 'AP Computer Science (Self-Study)',
        isSelfStudy: true,
        items: [
            { id: 201, title: 'Unit 1-3: OOP & Arrays', weight: 30, grade: null, status: 'Completed', dueDate: '' },
            { id: 202, title: 'Recursion Practice Exam', weight: 30, grade: null, status: 'Upcoming', dueDate: '2026-12-28' }
        ]
    }
];

function saveCourses() {
    localStorage.setItem(COURSES_STORAGE_KEY, JSON.stringify(courses));
}

function calculateCourseStats(course) {
    if (course.isSelfStudy) {
        // For self-study: progress is based on completed modules/weights
        const totalWeight = course.items.reduce((sum, item) => sum + (Number(item.weight) || 1), 0);
        const doneWeight = course.items
            .filter((item) => item.status === 'Completed')
            .reduce((sum, item) => sum + (Number(item.weight) || 1), 0);
        const pct = totalWeight > 0 ? Math.round((doneWeight / totalWeight) * 100) : 0;
        return { label: `${pct}% Done`, progress: pct };
    } else {
        // For graded courses: weighted average of completed graded items
        let earned = 0;
        let gradedWeight = 0;
        course.items.forEach((item) => {
            if (item.status === 'Completed' && item.grade !== null && item.grade !== '') {
                const w = Number(item.weight) || 0;
                earned += Number(item.grade) * w;
                gradedWeight += w;
            }
        });
        const avg = gradedWeight > 0 ? (earned / gradedWeight).toFixed(1) : '--';
        const progressVal = gradedWeight > 0 ? Math.min(100, Math.round(Number(avg))) : 0;
        return { label: avg === '--' ? 'No grades' : `${avg}% Avg`, progress: progressVal };
    }
}

function renderCourses() {
    coursesContainer.innerHTML = '';

    courses.forEach((course) => {
        const stats = calculateCourseStats(course);
        const block = document.createElement('div');
        block.className = 'courseBlock';

        block.innerHTML = `
            <div class="courseTopBar">
                <h3 class="courseTitle">${course.name}</h3>
                ${course.isSelfStudy ? '<span class="selfStudyTag">Self-Study</span>' : ''}
                <span class="courseAvgBadge">${stats.label}</span>
                <div class="courseMiniTrack" title="${stats.progress}%">
                    <div class="courseMiniFill" style="width: ${stats.progress}%"></div>
                </div>
                <button type="button" class="deleteCourseBtn" title="Delete course">&times;</button>
            </div>
            <table class="gradeTable">
                <thead>
                    <tr>
                        <th>${course.isSelfStudy ? 'Topic / Unit' : 'Assignment'}</th>
                        <th>${course.isSelfStudy ? 'Est. %' : 'Weight'}</th>
                        <th>Status</th>
                        <th>${course.isSelfStudy ? 'Target / Notes' : 'Grade / Due'}</th>
                    </tr>
                </thead>
                <tbody></tbody>
            </table>
            <button type="button" class="addItemRowBtn">+ Add ${course.isSelfStudy ? 'Unit / Task' : 'Assignment'}</button>
        `;

        // Delete Course
        block.querySelector('.deleteCourseBtn').addEventListener('click', () => {
            courses = courses.filter((c) => c.id !== course.id);
            saveCourses();
            renderCourses();
        });

        // Populate Table Rows
        const tbody = block.querySelector('tbody');
        course.items.forEach((item) => {
            const tr = document.createElement('tr');
            const isDone = item.status === 'Completed';

            let detailText = '';
            if (course.isSelfStudy) {
                detailText = isDone ? 'Mastered ✓' : (item.dueDate ? `Goal: ${item.dueDate}` : 'In progress');
            } else {
                detailText = isDone
                    ? (item.grade !== null && item.grade !== '' ? `<strong>${item.grade}%</strong>` : 'Graded')
                    : (item.dueDate ? `Due: ${item.dueDate}` : 'Pending');
            }

            tr.innerHTML = `
                <td>${item.title}</td>
                <td>${item.weight}%</td>
                <td>
                    <button type="button" class="statusPill ${isDone ? 'done' : 'todo'}">
                        ${isDone ? 'Completed' : 'Upcoming'}
                    </button>
                </td>
                <td>${detailText}</td>
            `;

            // Click status pill to toggle Completed <-> Upcoming (and prompt for grade if graded course)
            tr.querySelector('.statusPill').addEventListener('click', () => {
                if (!isDone) {
                    item.status = 'Completed';
                    if (!course.isSelfStudy) {
                        const entered = prompt(`Enter grade (%) for "${item.title}" (leave blank if ungraded):`, item.grade ?? '');
                        if (entered !== null && entered.trim() !== '' && !isNaN(entered)) {
                            item.grade = Number(entered);
                        }
                    }
                } else {
                    item.status = 'Upcoming';
                }
                saveCourses();
                renderCourses();
            });

            tbody.appendChild(tr);
        });

        // Inline Add Item Form
        const addBtn = block.querySelector('.addItemRowBtn');
        addBtn.addEventListener('click', () => {
            if (block.querySelector('.itemInlineForm')) return;
            const form = document.createElement('form');
            form.className = 'inlineForm itemInlineForm';
            form.style.marginTop = '0.4rem';
            form.innerHTML = `
                <input type="text" name="title" placeholder="${course.isSelfStudy ? 'Unit / Chapter' : 'Assignment name'}" required>
                <input type="number" name="weight" placeholder="Weight %" min="0" max="100" value="10" style="width: 65px;" required>
                ${!course.isSelfStudy ? '<input type="number" name="grade" placeholder="Grade % (opt)" min="0" max="100" style="width: 85px;">' : ''}
                <input type="date" name="dueDate" title="Due / Target Date">
                <button type="submit" class="miniPurpleBtn">Save</button>
            `;

            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const title = form.title.value.trim();
                const weight = Number(form.weight.value) || 0;
                const gradeVal = form.grade ? form.grade.value.trim() : '';
                const dueDate = form.dueDate.value;
                const hasGrade = gradeVal !== '' && !isNaN(gradeVal);

                course.items.push({
                    id: Date.now(),
                    title,
                    weight,
                    grade: hasGrade ? Number(gradeVal) : null,
                    status: hasGrade ? 'Completed' : 'Upcoming',
                    dueDate
                });

                saveCourses();
                renderCourses();
            });

            block.appendChild(form);
            form.title.focus();
        });

        coursesContainer.appendChild(block);
    });
}

openAddCourseBtn.addEventListener('click', () => {
    addCourseForm.hidden = !addCourseForm.hidden;
    if (!addCourseForm.hidden) courseNameInput.focus();
});

addCourseForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = courseNameInput.value.trim();
    if (!name) return;

    courses.push({
        id: Date.now(),
        name,
        isSelfStudy: isSelfStudyInput.checked,
        items: []
    });

    courseNameInput.value = '';
    isSelfStudyInput.checked = false;
    addCourseForm.hidden = true;
    saveCourses();
    renderCourses();
});

renderCourses();
