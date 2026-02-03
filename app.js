const { useState, useEffect, useReducer, useCallback, useRef } = React;
const { motion, AnimatePresence, useMotionValue, useTransform } = Motion;

// ==================== 本地存储 ====================
const STORAGE_KEY = 'spring_festival_game_v2';

const loadSavedData = () => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : { unlockedAchievements: [], completedIdentities: [] };
  } catch {
    return { unlockedAchievements: [], completedIdentities: [] };
  }
};

const saveData = (data) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.warn('Failed to save data:', e);
  }
};

// ==================== 状态管理 ====================
const initialState = {
  phase: 'start', // start, identity, intro, playing, daySummary, transition, ending, failure
  identity: null,
  day: 1,
  round: 1,
  stats: { mianzi: 50, lizi: 50 },
  history: [],
  currentCard: null,
  lastChoice: null,
  ending: null,
  failure: null,
  showingResult: false,
  dayStartStats: { mianzi: 50, lizi: 50 },
  consecutiveLeft: 0,
  consecutiveRight: 0,
  hasReachedDanger: false,
  activeTab: 'home', // home, log, achievements, about
  savedData: loadSavedData()
};

function gameReducer(state, action) {
  switch (action.type) {
    case 'START_GAME':
      return { ...state, phase: 'identity' };

    case 'SELECT_IDENTITY': {
      const identity = IDENTITIES.find(i => i.id === action.payload);
      return {
        ...state,
        identity: identity,
        stats: { ...identity.initialStats },
        dayStartStats: { ...identity.initialStats },
        phase: 'intro'
      };
    }

    case 'START_PLAYING': {
      const firstCard = CARDS_POOL[state.identity.id][1][0];
      return { ...state, phase: 'playing', currentCard: firstCard };
    }

    case 'MAKE_CHOICE': {
      const choice = state.currentCard.choices.find(c => c.id === action.payload);
      const newStats = {
        mianzi: Math.max(0, Math.min(100, state.stats.mianzi + choice.effects.mianzi)),
        lizi: Math.max(0, Math.min(100, state.stats.lizi + choice.effects.lizi))
      };

      // 检查是否进入危险区
      const inDanger = newStats.mianzi <= 20 || newStats.mianzi >= 80 ||
                      newStats.lizi <= 20 || newStats.lizi >= 80;

      // 检查失败条件
      let failure = null;
      const endings = ENDINGS_BY_IDENTITY[state.identity.id]?.failure || ENDINGS_BY_IDENTITY.juanwang.failure;

      if (state.stats.mianzi + choice.effects.mianzi <= 0) {
        failure = endings.mianzi_zero;
      } else if (state.stats.mianzi + choice.effects.mianzi >= 100) {
        failure = endings.mianzi_max;
      } else if (state.stats.lizi + choice.effects.lizi <= 0) {
        failure = endings.lizi_zero;
      } else if (state.stats.lizi + choice.effects.lizi >= 100) {
        failure = endings.lizi_max;
      }

      // 更新连续选择计数
      let newConsecLeft = action.payload === 'left' ? state.consecutiveLeft + 1 : 0;
      let newConsecRight = action.payload === 'right' ? state.consecutiveRight + 1 : 0;

      const historyEntry = {
        day: state.day,
        round: state.round,
        dayName: GAME_CONFIG.dayNames[state.day],
        cardTitle: state.currentCard.title,
        choiceId: action.payload,
        choiceText: choice.text,
        effects: choice.effects
      };

      if (failure) {
        return {
          ...state,
          phase: 'failure',
          stats: newStats,
          lastChoice: choice,
          history: [...state.history, historyEntry],
          failure: failure,
          hasReachedDanger: state.hasReachedDanger || inDanger
        };
      }

      return {
        ...state,
        stats: newStats,
        lastChoice: choice,
        history: [...state.history, historyEntry],
        showingResult: true,
        consecutiveLeft: newConsecLeft,
        consecutiveRight: newConsecRight,
        hasReachedDanger: state.hasReachedDanger || inDanger
      };
    }

    case 'NEXT_ROUND': {
      let nextDay = state.day;
      let nextRound = state.round + 1;

      if (nextRound > GAME_CONFIG.roundsPerDay) {
        // 进入每日总结
        return {
          ...state,
          phase: 'daySummary',
          showingResult: false
        };
      }

      const nextCard = CARDS_POOL[state.identity.id][nextDay][nextRound - 1];
      return {
        ...state,
        round: nextRound,
        currentCard: nextCard,
        lastChoice: null,
        showingResult: false
      };
    }

    case 'NEXT_DAY': {
      const nextDay = state.day + 1;

      if (nextDay > GAME_CONFIG.totalDays) {
        // 计算结局
        const endings = ENDINGS_BY_IDENTITY[state.identity.id]?.normal || ENDINGS_BY_IDENTITY.juanwang.normal;
        let ending;

        if (state.stats.mianzi >= 40 && state.stats.mianzi <= 60 &&
            state.stats.lizi >= 40 && state.stats.lizi <= 60) {
          ending = { id: 'perfect_balance', ...endings.perfect_balance };
        } else if (state.stats.mianzi >= 65 && state.stats.lizi >= 30) {
          ending = { id: 'face_winner', ...endings.face_winner };
        } else if (state.stats.lizi >= 65 && state.stats.mianzi >= 30) {
          ending = { id: 'inner_peace', ...endings.inner_peace };
        } else {
          ending = { id: 'survive', ...endings.survive };
        }

        // 更新成就
        const newSavedData = { ...state.savedData };
        if (!newSavedData.completedIdentities.includes(state.identity.id)) {
          newSavedData.completedIdentities = [...newSavedData.completedIdentities, state.identity.id];
        }

        // 检查并解锁成就
        const achievementsToUnlock = [];
        if (!newSavedData.unlockedAchievements.includes('survivor')) {
          achievementsToUnlock.push('survivor');
        }
        if (ending.id === 'perfect_balance' && !newSavedData.unlockedAchievements.includes('perfect_balance')) {
          achievementsToUnlock.push('perfect_balance');
        }
        if (state.stats.mianzi >= 70 && !newSavedData.unlockedAchievements.includes('face_master')) {
          achievementsToUnlock.push('face_master');
        }
        if (state.stats.lizi >= 70 && !newSavedData.unlockedAchievements.includes('inner_peace')) {
          achievementsToUnlock.push('inner_peace');
        }
        if (state.hasReachedDanger && !newSavedData.unlockedAchievements.includes('on_the_edge')) {
          achievementsToUnlock.push('on_the_edge');
        }
        if (state.consecutiveLeft >= 7 && !newSavedData.unlockedAchievements.includes('all_left')) {
          achievementsToUnlock.push('all_left');
        }
        if (state.consecutiveRight >= 7 && !newSavedData.unlockedAchievements.includes('all_right')) {
          achievementsToUnlock.push('all_right');
        }
        if (newSavedData.completedIdentities.length >= 2 && !newSavedData.unlockedAchievements.includes('multi_identity')) {
          achievementsToUnlock.push('multi_identity');
        }

        newSavedData.unlockedAchievements = [...new Set([...newSavedData.unlockedAchievements, ...achievementsToUnlock])];
        saveData(newSavedData);

        return {
          ...state,
          phase: 'ending',
          ending: ending,
          savedData: newSavedData
        };
      }

      return {
        ...state,
        phase: 'transition',
        day: nextDay,
        round: 1,
        dayStartStats: { ...state.stats }
      };
    }

    case 'CONTINUE_DAY': {
      const card = CARDS_POOL[state.identity.id][state.day][0];

      // 检查成就
      const newSavedData = { ...state.savedData };
      if (state.day >= 1 && !newSavedData.unlockedAchievements.includes('first_day')) {
        newSavedData.unlockedAchievements = [...newSavedData.unlockedAchievements, 'first_day'];
        saveData(newSavedData);
      }
      if (state.day >= 4 && !newSavedData.unlockedAchievements.includes('halfway')) {
        newSavedData.unlockedAchievements = [...newSavedData.unlockedAchievements, 'halfway'];
        saveData(newSavedData);
      }

      return {
        ...state,
        phase: 'playing',
        currentCard: card,
        lastChoice: null,
        savedData: newSavedData
      };
    }

    case 'SET_TAB':
      return { ...state, activeTab: action.payload };

    case 'RESTART':
      return { ...initialState, savedData: loadSavedData() };

    default:
      return state;
  }
}

// ==================== 工具函数 ====================
const getStatStatus = (value) => {
  if (value <= 20 || value >= 80) return 'danger';
  if (value <= 30 || value >= 70) return 'warning';
  if (value >= 40 && value <= 60) return 'balanced';
  return 'normal';
};

const getEffectColor = (effect) => {
  if (effect === 0) return 'transparent';
  const intensity = Math.min(Math.abs(effect) / 15, 1);
  const alpha = 0.4 + intensity * 0.6;
  if (effect > 0) return `rgba(34, 197, 94, ${alpha})`;
  return `rgba(239, 68, 68, ${alpha})`;
};

// ==================== 组件 ====================

// 开始页面
const StartScreen = ({ onStart }) => (
  <motion.div
    className="flex flex-col min-h-screen px-6 py-10 bg-gradient-to-b from-red-50 to-white"
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
  >
    <div className="flex-1 flex flex-col items-center justify-center">
      <motion.div
        className="text-8xl mb-6"
        animate={{ scale: [1, 1.1, 1], rotate: [0, 5, -5, 0] }}
        transition={{ duration: 3, repeat: Infinity }}
      >
        🏠
      </motion.div>

      <h1 className="text-3xl font-bold text-gray-900 mb-2">{GAME_CONFIG.title}</h1>
      <p className="text-gray-500 mb-8">一个关于回家的故事</p>

      <div className="bg-white rounded-2xl p-5 shadow-sm border border-gray-100 mb-8 max-w-sm">
        <h3 className="font-bold text-gray-800 mb-3">📖 游戏规则</h3>
        <ul className="text-sm text-gray-600 space-y-2">
          <li>• 左右滑动卡牌做出选择</li>
          <li>• 维持「面子」和「里子」的平衡</li>
          <li>• 数值归零或爆满都会失败</li>
          <li>• 坚持7天，迎接你的结局</li>
        </ul>
      </div>
    </div>

    <motion.button
      onClick={onStart}
      className="w-full py-4 bg-red-500 text-white rounded-2xl font-bold text-lg shadow-lg"
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
    >
      选择你的身份
    </motion.button>

    <p className="text-center text-xs text-gray-400 mt-4">
      🎮 最佳体验：保持面子和里子在中间区域
    </p>
  </motion.div>
);

// 身份选择页（修改：展示所有身份，锁定的置灰）
const IdentitySelect = ({ onSelect }) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const allIdentities = IDENTITIES; // 展示所有身份
  const currentIdentity = allIdentities[currentIndex];

  const handlePrev = () => {
    setCurrentIndex(prev => (prev - 1 + allIdentities.length) % allIdentities.length);
  };

  const handleNext = () => {
    setCurrentIndex(prev => (prev + 1) % allIdentities.length);
  };

  const handleSelect = () => {
    if (!currentIdentity.locked) {
      onSelect(currentIdentity.id);
    }
  };

  return (
    <motion.div
      className="flex flex-col min-h-screen px-6 py-10 bg-white"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <h2 className="text-2xl font-bold text-gray-900 mb-2">请选择你的身份:</h2>
      <p className="text-gray-400 mb-6">不同身份，不同的春节体验</p>

      <div className="flex-1 flex flex-col items-center justify-center">
        <motion.div
          key={currentIdentity.id}
          className={`w-full max-w-sm bg-gradient-to-b from-gray-50 to-white rounded-3xl p-6 border-2 shadow-lg relative overflow-hidden ${
            currentIdentity.locked ? 'border-gray-300' : 'border-gray-200'
          }`}
          initial={{ opacity: 0, x: 50 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -50 }}
        >
          {/* 锁定遮罩 */}
          {currentIdentity.locked && (
            <div className="absolute inset-0 bg-gray-200 bg-opacity-50 z-10 flex items-center justify-center">
              <div className="absolute top-4 right-4 text-3xl">🔒</div>
            </div>
          )}

          <div className={currentIdentity.locked ? 'opacity-50' : ''}>
            <div className="text-7xl text-center mb-4">{currentIdentity.emoji}</div>
            <h3 className="text-2xl font-bold text-center text-gray-900 mb-1">{currentIdentity.name}</h3>
            <p className="text-gray-500 text-center mb-4">{currentIdentity.subtitle}</p>
            <p className="text-gray-600 text-sm leading-relaxed mb-6">{currentIdentity.description}</p>

            {!currentIdentity.locked && (
              <div className="flex justify-center gap-6 text-sm">
                <div className="text-center">
                  <div className="text-gray-400 mb-1">面子</div>
                  <div className="font-bold text-gray-900">{currentIdentity.initialStats.mianzi}</div>
                </div>
                <div className="text-center">
                  <div className="text-gray-400 mb-1">里子</div>
                  <div className="font-bold text-gray-900">{currentIdentity.initialStats.lizi}</div>
                </div>
              </div>
            )}
          </div>
        </motion.div>

        <div className="flex items-center gap-6 mt-6">
          <button
            onClick={handlePrev}
            className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center text-gray-600"
          >
            ←
          </button>

          <div className="flex gap-2">
            {allIdentities.map((identity, idx) => (
              <div
                key={idx}
                className={`w-2 h-2 rounded-full transition-all ${
                  idx === currentIndex
                    ? (identity.locked ? 'bg-gray-400 w-4' : 'bg-gray-900 w-4')
                    : (identity.locked ? 'bg-gray-300' : 'bg-gray-400')
                }`}
              />
            ))}
          </div>

          <button
            onClick={handleNext}
            className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center text-gray-600"
          >
            →
          </button>
        </div>
      </div>

      <motion.button
        onClick={handleSelect}
        disabled={currentIdentity.locked}
        className={`w-full py-4 rounded-2xl font-bold transition-all ${
          currentIdentity.locked
            ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
            : 'bg-gray-900 text-white'
        }`}
        whileHover={currentIdentity.locked ? {} : { scale: 1.02 }}
        whileTap={currentIdentity.locked ? {} : { scale: 0.98 }}
      >
        {currentIdentity.locked ? '🔒 尚未解锁' : '踏上返乡路'}
      </motion.button>

      <p className="text-center text-xs text-gray-400 mt-4">
        已解锁 {IDENTITIES.filter(i => !i.locked).length} / {IDENTITIES.length} 个身份
      </p>
    </motion.div>
  );
};

// 故事开场
const StoryIntro = ({ identity, onComplete }) => {
  const [displayedText, setDisplayedText] = useState('');
  const [isComplete, setIsComplete] = useState(false);
  const fullText = STORY_INTRO[identity.id] || STORY_INTRO.juanwang;
  const indexRef = useRef(0);

  useEffect(() => {
    if (indexRef.current < fullText.length) {
      const timer = setTimeout(() => {
        setDisplayedText(fullText.slice(0, indexRef.current + 1));
        indexRef.current++;
      }, 30);
      return () => clearTimeout(timer);
    } else {
      setIsComplete(true);
    }
  }, [displayedText, fullText]);

  const handleClick = () => {
    if (!isComplete) {
      setDisplayedText(fullText);
      indexRef.current = fullText.length;
      setIsComplete(true);
    } else {
      onComplete();
    }
  };

  return (
    <motion.div
      className="flex flex-col min-h-screen px-6 py-12 bg-gray-900"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onClick={handleClick}
    >
      <div className="flex-1 flex items-center">
        <p className="text-lg text-gray-100 leading-loose whitespace-pre-line">
          {displayedText}
          {!isComplete && (
            <motion.span
              animate={{ opacity: [1, 0] }}
              transition={{ duration: 0.5, repeat: Infinity }}
              className="inline-block w-0.5 h-5 bg-white ml-1 align-middle"
            />
          )}
        </p>
      </div>

      <motion.div
        className="text-center"
        initial={{ opacity: 0 }}
        animate={{ opacity: isComplete ? 1 : 0.5 }}
      >
        <p className="text-gray-400">{isComplete ? '点击继续' : '点击跳过'}</p>
      </motion.div>
    </motion.div>
  );
};

// 数值条组件
const StatBar = ({ label, value, previewEffect }) => {
  const status = getStatStatus(value);

  const getBarColor = () => {
    if (status === 'danger') return 'bg-red-500';
    if (status === 'warning') return 'bg-orange-400';
    if (status === 'balanced') return 'bg-green-500';
    return 'bg-blue-500';
  };

  return (
    <div className="flex-1">
      <div className="flex justify-between items-center mb-1">
        <span className="text-xs font-medium text-gray-700">{label}</span>
        {previewEffect !== undefined && previewEffect !== 0 && (
          <motion.span
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex items-center gap-1"
          >
            <span
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: getEffectColor(previewEffect) }}
            />
            <span className={`text-xs font-bold ${previewEffect > 0 ? 'text-green-600' : 'text-red-500'}`}>
              {previewEffect > 0 ? '↑' : '↓'}
            </span>
          </motion.span>
        )}
      </div>
      <div className="stat-bar-track">
        <div className="safe-zone" />
        <div className="center-line" />
        <motion.div
          className={`stat-bar-fill ${getBarColor()}`}
          initial={{ width: 0 }}
          animate={{ width: `${value}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
      </div>
    </div>
  );
};

// 状态栏
const StatsPanel = ({ stats, previewEffects }) => (
  <div className="bg-gray-50 rounded-xl p-4">
    <div className="flex gap-4">
      <StatBar
        label="面子"
        value={stats.mianzi}
        previewEffect={previewEffects?.mianzi}
      />
      <StatBar
        label="里子"
        value={stats.lizi}
        previewEffect={previewEffects?.lizi}
      />
    </div>
  </div>
);

// 可滑动卡牌（修改：字体字号优化）
const SwipeCard = ({ card, showingResult, lastChoice, onSwipe, onPreviewChange, onFlipComplete }) => {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-200, 200], [-15, 15]);
  const [dragDirection, setDragDirection] = useState(null);

  const leftChoice = card.choices.find(c => c.id === 'left');
  const rightChoice = card.choices.find(c => c.id === 'right');

  useEffect(() => {
    if (showingResult) {
      const timer = setTimeout(onFlipComplete, 2000);
      return () => clearTimeout(timer);
    }
  }, [showingResult, onFlipComplete]);

  useEffect(() => {
    if (!showingResult && dragDirection) {
      const choice = dragDirection === 'left' ? leftChoice : rightChoice;
      onPreviewChange(choice?.effects || null);
    } else if (!dragDirection) {
      onPreviewChange(null);
    }
  }, [dragDirection, showingResult]);

  const handleDragEnd = (e, info) => {
    if (showingResult) return;
    if (info.offset.x > 80) {
      onSwipe('right');
    } else if (info.offset.x < -80) {
      onSwipe('left');
    }
    setDragDirection(null);
    onPreviewChange(null);
  };

  return (
    <div className="relative h-full flex flex-col" style={{ perspective: '1000px' }}>
      {/* 滑动提示 */}
      {!showingResult && (
        <>
          <div className="absolute inset-y-0 left-0 w-16 flex items-center justify-center pointer-events-none z-10">
            <motion.div
              className={`transition-all duration-200 ${dragDirection === 'left' ? 'opacity-100 scale-110' : 'opacity-30'}`}
            >
              <span className="text-2xl">👈</span>
            </motion.div>
          </div>
          <div className="absolute inset-y-0 right-0 w-16 flex items-center justify-center pointer-events-none z-10">
            <motion.div
              className={`transition-all duration-200 ${dragDirection === 'right' ? 'opacity-100 scale-110' : 'opacity-30'}`}
            >
              <span className="text-2xl">👉</span>
            </motion.div>
          </div>
        </>
      )}

      <motion.div
        className="mx-12 flex-1 relative"
        style={{
          x: showingResult ? 0 : x,
          rotate: showingResult ? 0 : rotate,
          transformStyle: 'preserve-3d'
        }}
        drag={showingResult ? false : "x"}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.7}
        onDrag={(e, info) => {
          if (showingResult) return;
          if (info.offset.x > 30) setDragDirection('right');
          else if (info.offset.x < -30) setDragDirection('left');
          else setDragDirection(null);
        }}
        onDragEnd={handleDragEnd}
        animate={{ rotateY: showingResult ? 180 : 0 }}
        transition={{ duration: 0.6, ease: "easeInOut" }}
      >
        {/* 正面 */}
        <motion.div
          className="absolute inset-0 bg-white border-2 border-gray-200 rounded-3xl overflow-hidden shadow-xl flex flex-col"
          style={{ backfaceVisibility: 'hidden' }}
        >
          <div className="flex-shrink-0 h-2/5 bg-gradient-to-b from-amber-50 to-white flex items-center justify-center relative">
            <span className="text-8xl">{card.emoji}</span>

            <AnimatePresence>
              {dragDirection && !showingResult && (
                <motion.div
                  className="absolute inset-0 flex items-center justify-center bg-gray-900 bg-opacity-90"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <span className="text-white font-bold text-xl px-6 text-center">
                    {dragDirection === 'left' ? leftChoice?.text : rightChoice?.text}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex-1 p-5 flex flex-col overflow-hidden">
            <h3 className="text-2xl font-bold text-gray-900 mb-3">{card.title}</h3>
            <p className="text-gray-600 leading-relaxed text-base flex-1 overflow-auto whitespace-pre-line">
              {card.description}
            </p>

            <div className="flex justify-between items-center mt-3 pt-3 border-t border-gray-100 text-sm font-medium text-gray-500">
              <div className="flex items-center gap-1">
                <span>←</span>
                <span className="truncate max-w-24">{leftChoice?.text}</span>
              </div>
              <div className="flex items-center gap-1">
                <span className="truncate max-w-24">{rightChoice?.text}</span>
                <span>→</span>
              </div>
            </div>
          </div>
        </motion.div>

        {/* 背面 - 结果 */}
        <motion.div
          className="absolute inset-0 bg-white border-2 border-gray-200 rounded-3xl overflow-hidden shadow-xl flex flex-col p-6"
          style={{
            backfaceVisibility: 'hidden',
            transform: 'rotateY(180deg)'
          }}
        >
          {lastChoice && (
            <>
              <div className="text-sm text-gray-400 mb-2">你选择了</div>
              <div className="inline-block self-start bg-gray-900 text-white px-4 py-2 rounded-xl mb-4 font-medium text-lg">
                {lastChoice.text}
              </div>

              <p className="text-gray-700 leading-relaxed flex-1 overflow-auto text-base">
                {lastChoice.consequence}
              </p>

              <div className="flex gap-3 mt-4">
                {lastChoice.effects.mianzi !== 0 && (
                  <span
                    className="px-3 py-1.5 rounded-lg text-sm font-medium"
                    style={{ backgroundColor: getEffectColor(lastChoice.effects.mianzi), color: lastChoice.effects.mianzi > 0 ? '#15803d' : '#dc2626' }}
                  >
                    面子 {lastChoice.effects.mianzi > 0 ? '↑' : '↓'}
                  </span>
                )}
                {lastChoice.effects.lizi !== 0 && (
                  <span
                    className="px-3 py-1.5 rounded-lg text-sm font-medium"
                    style={{ backgroundColor: getEffectColor(lastChoice.effects.lizi), color: lastChoice.effects.lizi > 0 ? '#15803d' : '#dc2626' }}
                  >
                    里子 {lastChoice.effects.lizi > 0 ? '↑' : '↓'}
                  </span>
                )}
              </div>

              <div className="text-center mt-4 text-xs text-gray-400">
                点击继续
              </div>
            </>
          )}
        </motion.div>
      </motion.div>
    </div>
  );
};

// 底部导航
const BottomNav = ({ activeTab, onTabChange, disabled }) => {
  const tabs = [
    { id: 'home', label: '主页', emoji: '🏠' },
    { id: 'log', label: '日志', emoji: '📜' },
    { id: 'achievements', label: '成就', emoji: '🏆' },
    { id: 'about', label: '关于', emoji: '❓' }
  ];

  return (
    <div className="flex border-t border-gray-200 bg-white">
      {tabs.map(tab => (
        <button
          key={tab.id}
          onClick={() => !disabled && onTabChange(tab.id)}
          disabled={disabled}
          className={`flex-1 py-3 flex flex-col items-center gap-1 transition-all ${
            activeTab === tab.id ? 'text-gray-900' : 'text-gray-400'
          } ${disabled ? 'opacity-50' : ''}`}
        >
          <span className="text-lg">{tab.emoji}</span>
          <span className="text-xs">{tab.label}</span>
        </button>
      ))}
    </div>
  );
};

// 日志页
const LogView = ({ history, onBack }) => (
  <motion.div
    className="flex flex-col h-full bg-white"
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
  >
    <div className="flex items-center justify-between p-4 border-b">
      <h3 className="font-bold text-lg text-gray-900">📜 日志明细</h3>
      <button onClick={onBack} className="text-gray-500 text-sm">返回游戏</button>
    </div>

    <div className="flex-1 overflow-auto p-4 no-scrollbar">
      {history.length === 0 ? (
        <p className="text-gray-400 text-center py-12">暂无记录</p>
      ) : (
        history.map((entry, index) => (
          <div key={index} className="mb-4 pb-4 border-b border-gray-100 last:border-0">
            <div className="text-xs text-gray-400 mb-1">
              {entry.dayName} · 第{entry.round}回合
            </div>
            <div className="font-medium text-gray-900 mb-1">「{entry.cardTitle}」</div>
            <div className="text-sm text-gray-600">→ {entry.choiceText}</div>
            <div className="flex gap-2 mt-2">
              {entry.effects.mianzi !== 0 && (
                <span className={`text-xs px-2 py-0.5 rounded ${entry.effects.mianzi > 0 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                  面子 {entry.effects.mianzi > 0 ? '+' : ''}{entry.effects.mianzi}
                </span>
              )}
              {entry.effects.lizi !== 0 && (
                <span className={`text-xs px-2 py-0.5 rounded ${entry.effects.lizi > 0 ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-600'}`}>
                  里子 {entry.effects.lizi > 0 ? '+' : ''}{entry.effects.lizi}
                </span>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  </motion.div>
);

// 成就页
const AchievementsView = ({ unlockedAchievements, onBack }) => (
  <motion.div
    className="flex flex-col h-full bg-white"
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
  >
    <div className="flex items-center justify-between p-4 border-b">
      <h3 className="font-bold text-lg text-gray-900">🏆 你的成就</h3>
      <button onClick={onBack} className="text-gray-500 text-sm">返回游戏</button>
    </div>

    <div className="flex-1 overflow-auto p-4 no-scrollbar">
      <div className="grid grid-cols-2 gap-3">
        {ACHIEVEMENTS.map(achievement => {
          const isUnlocked = unlockedAchievements.includes(achievement.id);
          return (
            <div
              key={achievement.id}
              className={`p-4 rounded-xl border-2 transition-all ${
                isUnlocked
                  ? 'border-amber-300 bg-amber-50'
                  : 'border-gray-200 bg-gray-50 opacity-60'
              }`}
            >
              <div className="text-3xl mb-2">{isUnlocked ? achievement.emoji : '🔒'}</div>
              <div className="font-bold text-sm text-gray-900 mb-1">{achievement.name}</div>
              <div className="text-xs text-gray-500">
                {isUnlocked ? achievement.description : achievement.unlockHint}
              </div>
              <div className={`text-xs mt-2 ${isUnlocked ? 'text-green-600' : 'text-gray-400'}`}>
                {isUnlocked ? '✓ 已解锁' : '未解锁'}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  </motion.div>
);

// 关于页
const AboutView = ({ onBack }) => (
  <motion.div
    className="flex flex-col h-full bg-white"
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
  >
    <div className="flex items-center justify-between p-4 border-b">
      <h3 className="font-bold text-lg text-gray-900">❓ 关于游戏</h3>
      <button onClick={onBack} className="text-gray-500 text-sm">返回游戏</button>
    </div>

    <div className="flex-1 overflow-auto p-6 no-scrollbar">
      <div className="text-center mb-8">
        <div className="text-6xl mb-4">🏠</div>
        <h2 className="text-2xl font-bold text-gray-900 mb-2">春节大冒险</h2>
        <p className="text-gray-500">v1.0.0</p>
      </div>

      <div className="space-y-6">
        <div>
          <h4 className="font-bold text-gray-900 mb-2">🎮 玩法说明</h4>
          <p className="text-sm text-gray-600 leading-relaxed">
            左右滑动卡牌做出选择，每个选择都会影响你的「面子」和「里子」。
            保持两个数值的平衡，既不能太高也不能太低。
            坚持7天，迎接属于你的春节结局。
          </p>
        </div>

        <div>
          <h4 className="font-bold text-gray-900 mb-2">📊 数值说明</h4>
          <ul className="text-sm text-gray-600 space-y-1">
            <li>• <strong>面子</strong>：外在形象、社会评价、家族荣誉</li>
            <li>• <strong>里子</strong>：内心感受、自我认同、真实需求</li>
            <li>• 数值触及 0 或 100 会导致游戏失败</li>
            <li>• 中间区域 (40-60) 是最佳平衡状态</li>
          </ul>
        </div>

        <div>
          <h4 className="font-bold text-gray-900 mb-2">💡 小提示</h4>
          <p className="text-sm text-gray-600 leading-relaxed">
            拖动卡牌时，数值条旁边会出现颜色提示。
            颜色越深，影响越大。绿色表示上升，红色表示下降。
          </p>
        </div>
      </div>
    </div>
  </motion.div>
);

// 游戏主界面
const GameBoard = ({ state, onChoice, onNextRound, onTabChange }) => {
  const dayName = GAME_CONFIG.dayNames[state.day];
  const dayTheme = GAME_CONFIG.dayThemes[state.day];
  const daysLeft = GAME_CONFIG.totalDays - state.day + 1;
  const [previewEffects, setPreviewEffects] = useState(null);

  // 处理非主页标签
  if (state.activeTab === 'log') {
    return (
      <div className="flex flex-col h-screen bg-white">
        <div className="flex-1 overflow-hidden">
          <LogView history={state.history} onBack={() => onTabChange('home')} />
        </div>
        <BottomNav activeTab={state.activeTab} onTabChange={onTabChange} />
      </div>
    );
  }

  if (state.activeTab === 'achievements') {
    return (
      <div className="flex flex-col h-screen bg-white">
        <div className="flex-1 overflow-hidden">
          <AchievementsView
            unlockedAchievements={state.savedData.unlockedAchievements}
            onBack={() => onTabChange('home')}
          />
        </div>
        <BottomNav activeTab={state.activeTab} onTabChange={onTabChange} />
      </div>
    );
  }

  if (state.activeTab === 'about') {
    return (
      <div className="flex flex-col h-screen bg-white">
        <div className="flex-1 overflow-hidden">
          <AboutView onBack={() => onTabChange('home')} />
        </div>
        <BottomNav activeTab={state.activeTab} onTabChange={onTabChange} />
      </div>
    );
  }

  return (
    <motion.div
      className="flex flex-col h-screen bg-white"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      {/* 顶部状态栏 */}
      <div className="flex-shrink-0 px-4 py-3 flex justify-between items-center border-b border-gray-100">
        <div>
          <div className="text-xs text-gray-400">当前身份</div>
          <div className="font-bold text-gray-900">{state.identity.emoji} {state.identity.name}</div>
        </div>
        <div className="text-center">
          <div className="text-xs text-gray-400">今日主题</div>
          <div className="font-bold text-gray-900">{dayTheme}</div>
        </div>
        <div className="text-right">
          <div className="text-xs text-gray-400">{dayName}</div>
          <div className="font-bold text-gray-900">距返工{daysLeft}天</div>
        </div>
      </div>

      {/* 数值条 */}
      <div className="flex-shrink-0 px-4 py-3">
        <StatsPanel stats={state.stats} previewEffects={previewEffects} />
      </div>

      {/* 卡牌指示器 */}
      <div className="flex justify-center gap-2 pb-2">
        {[1, 2, 3].map(r => (
          <div
            key={r}
            className={`w-2 h-2 rounded-full transition-all ${
              r === state.round
                ? 'bg-gray-900 w-4'
                : r < state.round
                  ? 'bg-gray-400'
                  : 'bg-gray-200'
            }`}
          />
        ))}
      </div>

      {/* 卡牌区域 */}
      <div className="flex-1 min-h-0 pb-2">
        <SwipeCard
          card={state.currentCard}
          showingResult={state.showingResult}
          lastChoice={state.lastChoice}
          onSwipe={onChoice}
          onPreviewChange={setPreviewEffects}
          onFlipComplete={onNextRound}
        />
      </div>

      {/* 底部导航 */}
      <BottomNav
        activeTab={state.activeTab}
        onTabChange={onTabChange}
        disabled={state.showingResult}
      />
    </motion.div>
  );
};

// 每日总结页
const DaySummary = ({ state, onNextDay }) => {
  const dayName = GAME_CONFIG.dayNames[state.day];
  const quote = GAME_CONFIG.dayQuotes[state.day];
  const emoji = GAME_CONFIG.dayEmoji[state.day];

  const mianziChange = state.stats.mianzi - state.dayStartStats.mianzi;
  const liziChange = state.stats.lizi - state.dayStartStats.lizi;

  return (
    <motion.div
      className="flex flex-col min-h-screen px-6 py-10 bg-gradient-to-b from-indigo-50 to-white"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <div className="flex-1 flex flex-col items-center justify-center">
        <motion.div
          className="text-7xl mb-6"
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", bounce: 0.5 }}
        >
          {emoji}
        </motion.div>

        <h2 className="text-3xl font-bold text-gray-900 mb-2">{dayName}</h2>
        <p className="text-gray-500 mb-8">今日总结</p>

        <div className="w-full max-w-sm bg-white rounded-2xl p-6 shadow-lg mb-6">
          <h4 className="text-sm text-gray-400 mb-4">📊 数值变化</h4>

          <div className="flex justify-around mb-6">
            <div className="text-center">
              <div className="text-gray-400 text-sm mb-1">面子</div>
              <div className={`text-2xl font-bold ${mianziChange >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                {mianziChange >= 0 ? '+' : ''}{mianziChange}
              </div>
              <div className="text-gray-500 text-sm">当前 {state.stats.mianzi}</div>
            </div>
            <div className="text-center">
              <div className="text-gray-400 text-sm mb-1">里子</div>
              <div className={`text-2xl font-bold ${liziChange >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                {liziChange >= 0 ? '+' : ''}{liziChange}
              </div>
              <div className="text-gray-500 text-sm">当前 {state.stats.lizi}</div>
            </div>
          </div>

          <div className="border-t border-gray-100 pt-4">
            <h4 className="text-sm text-gray-400 mb-2">💬 今日语录</h4>
            <p className="text-gray-700 italic">"{quote}"</p>
          </div>
        </div>
      </div>

      <motion.button
        onClick={onNextDay}
        className="w-full py-4 bg-indigo-600 text-white rounded-2xl font-bold"
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
      >
        😴 睡觉，进入下一天
      </motion.button>
    </motion.div>
  );
};

// 过渡页
const DayTransition = ({ day, onContinue }) => {
  const dayName = GAME_CONFIG.dayNames[day];
  const emoji = GAME_CONFIG.dayEmoji[day];
  const theme = GAME_CONFIG.dayThemes[day];

  useEffect(() => {
    const timer = setTimeout(onContinue, 2000);
    return () => clearTimeout(timer);
  }, [onContinue]);

  return (
    <motion.div
      className="flex flex-col items-center justify-center min-h-screen bg-gradient-to-b from-amber-50 to-white"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      onClick={onContinue}
    >
      <motion.div
        initial={{ scale: 0.5, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", bounce: 0.5 }}
        className="text-8xl mb-6"
      >
        {emoji}
      </motion.div>

      <motion.h1
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.2 }}
        className="text-4xl font-bold text-gray-900 mb-2"
      >
        {dayName}
      </motion.h1>

      <motion.p
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.4 }}
        className="text-xl text-gray-500"
      >
        {theme}
      </motion.p>

      <motion.p
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 1 }}
        className="absolute bottom-12 text-gray-400"
      >
        点击继续
      </motion.p>
    </motion.div>
  );
};

// 失败页
const FailureScreen = ({ failure, onRestart }) => (
  <motion.div
    className="flex flex-col min-h-screen bg-gray-900 px-6 py-12"
    initial={{ opacity: 0 }}
    animate={{ opacity: 1 }}
  >
    <div className="flex-1 flex flex-col justify-center items-center text-center">
      <motion.div
        className="text-8xl mb-6"
        initial={{ scale: 0, rotate: -180 }}
        animate={{ scale: 1, rotate: 0 }}
        transition={{ type: "spring", bounce: 0.5 }}
      >
        {failure.emoji}
      </motion.div>

      <motion.h2
        className="text-3xl font-bold text-white mb-4"
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.2 }}
      >
        {failure.title}
      </motion.h2>

      <motion.div
        className="bg-red-500 text-white px-4 py-2 rounded-xl text-sm font-medium mb-6"
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.3 }}
      >
        游戏结束
      </motion.div>

      <motion.p
        className="text-gray-300 leading-relaxed whitespace-pre-line max-w-sm"
        initial={{ y: 20, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ delay: 0.4 }}
      >
        {failure.text}
      </motion.p>
    </div>

    <motion.button
      onClick={onRestart}
      className="w-full py-4 bg-white text-gray-900 rounded-2xl font-bold"
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
    >
      重新开始
    </motion.button>
  </motion.div>
);

// 结局页
const EndingScreen = ({ state, onRestart }) => {
  const { ending, stats } = state;

  return (
    <motion.div
      className="flex flex-col min-h-screen bg-gradient-to-b from-amber-50 to-white px-6 py-12"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <div className="flex-1 flex flex-col justify-center items-center text-center">
        <motion.div
          className="text-8xl mb-6"
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", bounce: 0.5 }}
        >
          {ending.emoji}
        </motion.div>

        <motion.h2
          className="text-3xl font-bold text-gray-900 mb-6"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.2 }}
        >
          {ending.name}
        </motion.h2>

        <motion.p
          className="text-gray-600 leading-relaxed whitespace-pre-line max-w-sm mb-8"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.4 }}
        >
          {ending.text}
        </motion.p>

        <motion.div
          className="flex gap-12"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ delay: 0.6 }}
        >
          <div className="text-center">
            <div className="text-3xl font-bold text-gray-900">{stats.mianzi}</div>
            <div className="text-sm text-gray-400 mt-1">面子</div>
          </div>
          <div className="text-center">
            <div className="text-3xl font-bold text-gray-900">{stats.lizi}</div>
            <div className="text-sm text-gray-400 mt-1">里子</div>
          </div>
        </motion.div>
      </div>

      <div className="space-y-3">
        <motion.button
          onClick={onRestart}
          className="w-full py-4 bg-gray-900 text-white rounded-2xl font-bold"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
        >
          再玩一次
        </motion.button>

        <motion.button
          className="w-full py-4 border-2 border-gray-300 text-gray-700 rounded-2xl font-bold"
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
        >
          分享结局
        </motion.button>
      </div>
    </motion.div>
  );
};

// 主应用
function App() {
  const [state, dispatch] = useReducer(gameReducer, initialState);

  const handleStart = useCallback(() => dispatch({ type: 'START_GAME' }), []);
  const handleSelectIdentity = useCallback((id) => dispatch({ type: 'SELECT_IDENTITY', payload: id }), []);
  const handleIntroComplete = useCallback(() => dispatch({ type: 'START_PLAYING' }), []);
  const handleChoice = useCallback((id) => dispatch({ type: 'MAKE_CHOICE', payload: id }), []);
  const handleNextRound = useCallback(() => dispatch({ type: 'NEXT_ROUND' }), []);
  const handleNextDay = useCallback(() => dispatch({ type: 'NEXT_DAY' }), []);
  const handleContinueDay = useCallback(() => dispatch({ type: 'CONTINUE_DAY' }), []);
  const handleRestart = useCallback(() => dispatch({ type: 'RESTART' }), []);
  const handleTabChange = useCallback((tab) => dispatch({ type: 'SET_TAB', payload: tab }), []);

  return (
    <div className="h-screen bg-white overflow-hidden">
      <AnimatePresence mode="wait">
        {state.phase === 'start' && (
          <StartScreen key="start" onStart={handleStart} />
        )}
        {state.phase === 'identity' && (
          <IdentitySelect key="identity" onSelect={handleSelectIdentity} />
        )}
        {state.phase === 'intro' && (
          <StoryIntro key="intro" identity={state.identity} onComplete={handleIntroComplete} />
        )}
        {state.phase === 'playing' && (
          <GameBoard
            key="playing"
            state={state}
            onChoice={handleChoice}
            onNextRound={handleNextRound}
            onTabChange={handleTabChange}
          />
        )}
        {state.phase === 'daySummary' && (
          <DaySummary key="daySummary" state={state} onNextDay={handleNextDay} />
        )}
        {state.phase === 'transition' && (
          <DayTransition key="transition" day={state.day} onContinue={handleContinueDay} />
        )}
        {state.phase === 'failure' && (
          <FailureScreen key="failure" failure={state.failure} onRestart={handleRestart} />
        )}
        {state.phase === 'ending' && (
          <EndingScreen key="ending" state={state} onRestart={handleRestart} />
        )}
      </AnimatePresence>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);