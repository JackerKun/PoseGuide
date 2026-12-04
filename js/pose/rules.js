/**
 * 建议规则引擎：把骨架偏差翻译成"能照着做"的一句话。
 * 纯逻辑 + 帧间去抖，无 DOM 依赖。规则表见 docs/开发文档.md §7.5。
 */

const DEFAULTS = { minFrames: 5, cooldown: 4000 };

/** 取低的那侧肩（返回 1=画面左, 2=画面右，以输入坐标为准） */
function lowerSide(yLeft, yRight) {
  return yLeft > yRight ? 'left' : 'right';
}

export const RULES = [
  {
    id: 'R01', part: 'head', level: 2, minFrames: 6, cooldown: 6000,
    check: f => Math.abs(f.cur.ratios.headTilt) > 9,
    text: f => `头摆正一点（现在歪了约 ${Math.round(Math.abs(f.cur.ratios.headTilt))}°），两边耳朵放平`
  },
  {
    id: 'R02', part: 'head', level: 2, minFrames: 6, cooldown: 6000,
    check: f => {
      const d = f.noseEyeDy;
      return d > 0.032 || d < 0.002;
    },
    text: f => f.noseEyeDy > 0.032
      ? '下巴抬一点，视线和镜头齐平'
      : '下巴收一点，眼神往下带一点更自然'
  },
  {
    id: 'R03', part: 'shoulder', level: 3, minFrames: 5, cooldown: 5000,
    check: f => Math.abs(f.cur.angles.shoulderLine) > 9,
    text: f => {
      const low = lowerSide(f.cur._shoulders[0][1], f.cur._shoulders[1][1]);
      const deg = Math.round(Math.abs(f.cur.angles.shoulderLine));
      return `偏低的${low === 'left' ? '左' : '右'}肩抬高约 ${Math.min(9, Math.max(2, Math.round(deg / 2)))} 厘米，两边肩膀放平`;
    }
  },
  {
    id: 'R04', part: 'torso', level: 3, minFrames: 6, cooldown: 7000,
    check: f => f.cur.ratios.shoulderToHip < 0.24,
    text: () => '背挺直、肩打开，别含胸'
  },
  {
    id: 'R05', part: 'torso', level: 2, minFrames: 6, cooldown: 6000,
    check: f => Math.abs(f.cur.angles.torsoLean) > 11,
    text: f => `上身往${f.cur.angles.torsoLean > 0 ? '左' : '右'}回正一点，别整个人倒过去`
  },
  {
    id: 'R06', part: 'torso', level: 2, minFrames: 6, cooldown: 8000,
    check: f => !!f.ref && Math.abs(f.cur._twist) + 0.05 < Math.abs(f.ref._twist),
    text: () => '腰先拧过去，肩膀别跟着一起转'
  },
  {
    id: 'R07', part: 'arms', level: 2, minFrames: 5, cooldown: 6000,
    check: f => {
      const straight = Math.max(f.cur.angles.lElbow, f.cur.angles.rElbow);
      const refStraight = f.ref ? Math.max(f.ref.angles.lElbow, f.ref.angles.rElbow) : 180;
      return straight > 172 && refStraight < 168;
    },
    text: () => '手肘微弯一点，别绷直'
  },
  {
    id: 'R08', part: 'arms', level: 3, minFrames: 6, cooldown: 7000,
    check: f => Math.min(f.cur.ratios.handToHipL, f.cur.ratios.handToHipR) < 0.11,
    text: () => '手离身体远一点，露出腰线更显瘦'
  },
  {
    id: 'R09', part: 'arms', level: 3, minFrames: 4, cooldown: 5000,
    check: f => f.handNearFace,
    text: () => '手往下放一点，别挡住脸'
  },
  {
    id: 'R10', part: 'hips', level: 2, minFrames: 6, cooldown: 7000,
    check: f => !!f.ref && Math.abs(f.cur.angles.hipLine - f.ref.angles.hipLine) > 12,
    text: f => `胯往${f.cur.angles.hipLine - f.ref.angles.hipLine > 0 ? '左' : '右'}顶一点，线条更自然`
  },
  {
    id: 'R11', part: 'legs', level: 3, minFrames: 6, cooldown: 7000,
    check: f => f.cur.ratios.footGap < 0.05,
    text: () => '一只脚往前半步，重心放在后脚'
  },
  {
    id: 'R12', part: 'framing', level: 3, minFrames: 4, cooldown: 5000,
    check: f => f.framing.issues.includes('headroom'),
    text: () => '上面留一点空间，退半步或把镜头抬高'
  },
  {
    id: 'R13', part: 'framing', level: 3, minFrames: 4, cooldown: 5000,
    check: f => f.framing.issues.includes('footcut'),
    text: () => '脚被裁掉了，往后退一步'
  },
  {
    id: 'R14', part: 'framing', level: 2, minFrames: 8, cooldown: 8000,
    check: f => f.framing.issues.includes('toosmall') || f.framing.issues.includes('toobig'),
    text: f => f.framing.issues.includes('toosmall')
      ? '走近一点，让人物充满画面'
      : '退远一点，别让人物顶满画面'
  },
  {
    id: 'R15', part: 'legs', level: 1, minFrames: 10, cooldown: 9000,
    check: f => Math.abs(f.hipAnkleDx) > 0.10,
    text: () => '重心压到后脚上，前脚虚一点'
  },
  {
    id: 'R16', part: 'light', level: 1, minFrames: 15, cooldown: 20000,
    check: f => f.brightness != null && f.brightness < 45,
    text: () => '光线有点暗，往亮的地方挪一步'
  }
];

export class RuleEngine {
  constructor(rules = RULES, opts = {}) {
    this.rules = rules;
    this.cooldownScale = opts.cooldownScale ?? 1;
    this.state = new Map();
    this.active = [];
  }

  reset() {
    this.state.clear();
    this.active = [];
  }

  /**
   * @param {Object} frame { cur, ref, framing, noseEyeDy, handNearFace, hipAnkleDx, brightness }
   * @param {number} now 毫秒时间戳
   * @returns {Array<{id,part,level,text}>} 该帧应显示的（最多 2 条）
   */
  evaluate(frame, now = Date.now()) {
    const fired = [];
    for (const rule of this.rules) {
      const st = this.state.get(rule.id) ?? { hit: 0, last: -Infinity };
      let ok = false;
      try { ok = !!rule.check(frame); } catch { ok = false; }
      st.hit = ok ? st.hit + 1 : Math.max(0, st.hit - 1);
      const minFrames = rule.minFrames ?? DEFAULTS.minFrames;
      const cooldown = (rule.cooldown ?? DEFAULTS.cooldown) * this.cooldownScale;
      if (st.hit >= minFrames && now - st.last > cooldown) {
        st.last = now;
        st.hit = 0;
        fired.push({ id: rule.id, part: rule.part, level: rule.level, text: rule.text(frame) });
      }
      this.state.set(rule.id, st);
    }
    fired.sort((a, b) => b.level - a.level || a.id.localeCompare(b.id));
    const shown = fired.slice(0, 2);
    if (shown.length) this.active = shown;
    return shown;
  }
}

/** 通用（无参考姿势）模式下的整体建议：只保留与"好看"有关的基础规则 */
export const GENERAL_RULE_IDS = ['R01', 'R02', 'R03', 'R04', 'R08', 'R09', 'R11', 'R12', 'R13', 'R14', 'R15', 'R16'];

export function generalEngine() {
  return new RuleEngine(RULES.filter(r => GENERAL_RULE_IDS.includes(r.id)));
}