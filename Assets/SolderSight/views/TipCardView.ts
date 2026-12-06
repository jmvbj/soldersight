// TipCardView：Wrist_Card 提示卡（v1 需求 7.1~7.5、8.3、8.4；v2 需求 17.1~17.5，任务 16.1）
//
// v2 定位规则：
//   - preview 模式（或未连接 inputService）：与 v1 完全相同，挂在虚拟烙铁手柄一侧；
//   - device 模式：卡片跟随 SettingsPanel 的 Hand（握烙铁那只手）的手腕，位于手腕内侧（右手在左、左手在右）上方；
//     该手连续 handLostSeconds（默认 0.5）秒未被追踪则停靠到 dockAnchor（缺省为本节点父节点）局部 dockOffsetCm 处；重新追踪到后回到手腕；
//     device 模式下不使用烙铁靠近判断，有目标就显示，无目标（全部完成）隐藏。
//   - 语言取自 SettingsPanel.getLanguage()（未连接 settings 时为 zh，与 v1 输出一致）；语言或手变化后下一帧刷新（远小于 0.5 秒）。
//   - 极性行同时识别中文 "极性："与英文 "Polarity:"前缀（tipResolver 不变，在视图层兼容）。
//
// ----- 以下为 v1 说明 -----
// TipCardView：跟随烙铁的提示卡（需求 7.1~7.5、8.3、8.4）
// 视觉决定以 devpost/design-brief.md 为准：
//   - 提示卡贴在握烙铁那只手的下半段，即烙铁手柄靠手的一侧，用固定偏移跟着烙铁移动；
//     放在手柄一侧（烙铁在视野右半边时放左侧，反之放右侧，保证留在视野内），
//     位于手柄末端的"Done"按钮下方，避开烙铁尖与焊盘；
//   - 内容：数值（不显示位号）、烙铁温度、烙铁头类型（尖头/刀头/马蹄头）、防虚焊要点；
//     二极管/ESD 等有极性说明时再追加极性；全部来自 resolveTip（Tips_Data），脚本内不硬编码焊接建议；
//   - 预留 AI_Hint 一行（来自可选的 AiHintService），无内容时隐藏；
//   - 烙铁靠近板子且有目标元件时出现，烙铁离开板子或无目标时收起；
//   - 浅色文字 + 深色描边 + 半透明蓝色底板（加色显示下纯黑会透明，底板取中等亮度的蓝）。
//
// 场景要求：
//   TipCard（任意节点，建议放在 VirtualTable 下）挂本脚本；ironRoot 连到 IronRoot。
//   本脚本每帧把自己的节点移到烙铁手柄旁并朝向用户，运行时子节点挂在其下。
//
// 对外接口（任务 7.1 的 MainController 调用，本脚本不订阅 StepController）：
//   showFor(component)              设置当前目标元件，立即（同一帧）刷新内容；传入 null 等价于 hide()
//   hide()                          清除目标并收起
//   setVisibleByProximity(near)     手动告知烙铁是否靠近板子；调用后不再使用 ironBehavior 的自动判断
//   isShown()                       当前是否可见
//   getTarget()                     当前目标元件
//
// 靠近判断：未手动调用 setVisibleByProximity 且连接了 ironBehavior 时，每帧用 getTip() 判断
//   烙铁尖在板面范围外扩 nearMarginMm 内，且离板面高度不超过 nearHeightMm。
//
// 调试：勾选 debugShow 后启动即对 debugRef（默认 R1）显示提示卡并忽略靠近判断（默认关闭，演示完需关回）。
//
// 生命周期：onAwake 只绑定事件；创建节点、读数据在 OnStartEvent 之后。

import WorldCameraFinderProvider from 'InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider';
import { Component as BoardComponent, Language, TipEntry } from '../logic/types';
import { BoardRepository, TipsRepository } from '../logic/repository';
import { resolveTip } from '../logic/tipResolver';
import { tipsData } from '../data/tips_data';
import { getActiveBoard, getBoardDims, BoardDims } from './ActiveBoard';
import { VirtualIronBehavior } from './VirtualIronBehavior';
import { AiHintService } from './AiHintService';
import { SettingsPanel, HandSide } from './SettingsPanel';
import { InputService } from './input/InputService';
import { DeviceInput } from './input/DeviceInput';

/** Text.size 与世界空间 em 高度（厘米）的换算：em = size / 43.886 */
const TEXT_SIZE_PER_CM = 43.886;
/** 渲染顺序：底板、文字，均高于叠加层文字（40）与扫描线（50）与完成提示（60） */
const ORDER_BG = 70;
const ORDER_TEXT = 71;
/** 行高相对字高的倍数；块间距、内边距（厘米） */
const LINE_SPACING = 1.35;
const BLOCK_GAP_CM = 0.3;
const PADDING_CM = 0.45;
/** 手柄半径（厘米），Iron_Handle 直径 1.8 */
const HANDLE_RADIUS_CM = 0.9;
/** 西文/数字字符宽度相对字高的估计值（CJK 与全角符号按 1 计） */
const LATIN_WIDTH_EM = 0.58;

const COLOR_BG = new vec4(0.1, 0.22, 0.4, 0.9);
const COLOR_TITLE = new vec4(1.0, 0.93, 0.5, 1);
const COLOR_SPEC = new vec4(1.0, 1.0, 1.0, 1);
const COLOR_POINTS = new vec4(0.88, 0.94, 1.0, 1);
const COLOR_POLARITY = new vec4(1.0, 0.72, 0.38, 1);
const COLOR_AI = new vec4(0.6, 1.0, 0.88, 1);
const COLOR_OUTLINE = new vec4(0.02, 0.05, 0.1, 1);

/** 极性行前缀（中英文、全角/半角冒号）；tipResolver 输出 "极性："或 "Polarity: " */
export function isPolarityLine(line: string): boolean {
  return /^(极性[：:]|Polarity[：:])/.test(line);
}

/** 提示卡的一个文字块：一个 Text 组件，内容为若干已折行的文字 */
interface Block {
  obj: SceneObject;
  text: Text;
  lines: string[];
  emCm: number;
}

@component
export class TipCardView extends BaseScriptComponent {
  @input
  @hint('IronRoot：烙铁根节点（局部 +Y 为手柄方向），提示卡以它为基准定位')
  ironRoot: SceneObject;

  @input
  @allowUndefined
  @hint('可选：VirtualIronBehavior，用于自动判断烙铁是否靠近板子')
  ironBehavior: VirtualIronBehavior;

  @input
  @allowUndefined
  @hint('可选：AiHintService；无内容或失败时 AI_Hint 行隐藏')
  aiHintService: AiHintService;

  @input
  @allowUndefined
  @hint('SettingsPanel：提供 Language 与 Hand；留空则语言为 zh（与 v1 一致）、手为 right')
  settings: SettingsPanel;

  @input
  @allowUndefined
  @hint('InputService：提供输入模式（preview / device）；留空按 preview 处理，即沿用 v1 挂烙铁手柄')
  inputService: InputService;

  @input
  @allowUndefined
  @hint('DeviceInput：提供手腕位置；留空则使用 inputService 上连接的 deviceInput，仍没有则 device 模式一直停靠')
  deviceInput: DeviceInput;

  @input
  @allowUndefined
  @hint('停靠点节点（板边固定位置）；留空使用本节点的父节点。位置由 dockOffsetCm 相对该节点给出')
  dockAnchor: SceneObject;

  @input
  @hint('停靠位置：相对停靠点节点的局部坐标（厘米），卡片左上角落在此处；在场景（任务 16.2）中调整到板边外')
  dockOffsetCm: vec3 = new vec3(-10, 8, 0);

  @input
  @hint('手部未被追踪超过多少秒后停靠板边，默认 0.5')
  handLostSeconds: number = 0.5;

  @input
  @hint('卡片右（左）边缘到手腕的水平距离（厘米），默认 3')
  wristSideOffsetCm: number = 3;

  @input
  @hint('卡片上边缘高出手腕的距离（厘米），默认 4')
  wristTopOffsetCm: number = 4;

  @input
  @hint('Assets/Plane.mesh：1×1 厘米平面网格，用于底板')
  planeMesh: RenderMesh;

  @input
  @hint('OverlayMaterial：无光照、Normal 混合的材质，运行时克隆给底板')
  bgMaterial: Material;

  @input
  @allowUndefined
  @hint('可选：字体资源；留空使用默认字体')
  font: Font;

  @input
  @hint('卡片宽度（厘米），7~9 之间，默认 8.4')
  cardWidthCm: number = 7.2;

  @input
  @hint('正文字高（厘米），默认 0.5，45 厘米处可读')
  bodyEmCm: number = 0.46;

  @input
  @hint('标题（数值）字高（厘米）')
  titleEmCm: number = 0.7;

  @input
  @hint('最多显示几条防虚焊要点，默认 2（卡片不宜过高）')
  maxPoints: number = 2;

  @input
  @hint('定位点在手柄上的位置：IronRoot 局部 Y（厘米），手柄靠手一侧约 3.5~8.5，默认 6')
  anchorAlongHandleCm: number = 6;

  @input
  @hint('卡片左边缘到手柄轴线的水平距离（厘米），默认 2.6')
  sideOffsetCm: number = 2.6;

  @input
  @hint('卡片上边缘高出定位点的距离（厘米），默认 3.0；需低于 Done 按钮下沿')
  topOffsetCm: number = 3.0;

  @input
  @hint('靠近板子判断：烙铁尖在板面范围外扩多少毫米内算靠近，默认 40')
  nearMarginMm: number = 40;

  @input
  @hint('靠近板子判断：烙铁尖离板面高度上限（毫米），默认 80')
  nearHeightMm: number = 80;

  @input
  @hint('仅调试：启动即显示 debugRef 的提示卡并忽略靠近判断，演示完请关回（默认关）')
  debugShow: boolean = false;

  @input
  @hint('仅调试：debugShow 使用的元件位号，默认 R1；D2 可验证极性行')
  debugRef: string = 'R1';

  private root: SceneObject | null = null;
  private bgObj: SceneObject | null = null;
  private bgMat: Material | null = null;
  private titleBlock: Block | null = null;
  private specBlock: Block | null = null;
  private pointsBlock: Block | null = null;
  private polarityBlock: Block | null = null;
  private aiBlock: Block | null = null;

  private tips: TipsRepository | null = null;
  private target: BoardComponent | null = null;
  /** 每次 showFor 自增，用于丢弃过期的 AI 异步结果 */
  private token: number = 0;
  private near: boolean = true;
  private manualNear: boolean = false;
  private shown: boolean = false;
  private ready: boolean = false;
  /** 卡片在手柄的哪一侧：+1 为用户视角右侧，-1 为左侧 */
  private sideSign: number = -1;
  /** 上一次用于渲染的语言；变化时重新填充内容 */
  private lastLang: Language | null = null;
  /** 上一次的手；变化时重置手腕跟随 */
  private lastHand: HandSide | null = null;
  /** 手部开始丢失的时间（getTime()）；null 表示当前被追踪 */
  private lostSince: number | null = null;
  private docked: boolean = false;

  onAwake(): void {
    // onAwake 只绑定事件，不访问其它组件
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('LateUpdateEvent').bind(() => this.onLateUpdate());
  }

  private onStart(): void {
    if (isNull(this.ironRoot) || isNull(this.planeMesh) || isNull(this.bgMaterial)) {
      print('[TipCardView] 错误：ironRoot、planeMesh 或 bgMaterial 未连接，提示卡不可用');
      return;
    }
    try {
      this.tips = TipsRepository.fromObject('tips_data.ts', tipsData, { logger: (m: string) => print('[TipCardView] ' + m) });
    } catch (e) {
      print('[TipCardView] 错误：加载 Tips_Data 失败，提示卡将只显示数值：' + String(e));
      this.tips = null;
    }
    try {
      const root = global.scene.createSceneObject('TipCardVisual');
      root.setParent(this.getSceneObject());
      this.root = root;

      const bg = global.scene.createSceneObject('TipCardBg');
      bg.setParent(root);
      const visual = bg.createComponent('Component.RenderMeshVisual');
      visual.mesh = this.planeMesh;
      this.bgMat = this.bgMaterial.clone();
      this.bgMat.mainPass.baseColor = COLOR_BG;
      visual.mainMaterial = this.bgMat;
      visual.setRenderOrder(ORDER_BG);
      // Plane 网格平放在 XZ 面，绕 X 轴转 90° 立起来，法线朝本节点 +Z
      bg.getTransform().setLocalRotation(quat.angleAxis(Math.PI / 2, vec3.right()));
      this.bgObj = bg;

      const body = this.bodyEm();
      this.titleBlock = this.makeBlock('Title', this.titleEmCm > 0 ? this.titleEmCm : 0.8, COLOR_TITLE);
      this.specBlock = this.makeBlock('Spec', body, COLOR_SPEC);
      this.pointsBlock = this.makeBlock('Points', body, COLOR_POINTS);
      this.polarityBlock = this.makeBlock('Polarity', body, COLOR_POLARITY);
      this.aiBlock = this.makeBlock('AI_Hint', body, COLOR_AI);
      root.enabled = false;
      this.ready = true;
    } catch (e) {
      print('[TipCardView] 错误：创建提示卡节点失败：' + String(e));
      this.ready = false;
      return;
    }

    print('[TipCardView] 就绪：提示卡已隐藏');
    if (this.debugShow) {
      print('[TipCardView] 调试开关已开启，显示 ' + this.debugRef + ' 的提示卡（演示完请关回）');
      try {
        const repo = BoardRepository.fromObject('board_data.ts', getActiveBoard());
        const c = repo.getComponent(this.debugRef);
        if (c === undefined) {
          print('[TipCardView] 错误：调试位号不存在：' + this.debugRef);
        } else {
          this.showFor(c);
        }
      } catch (e) {
        print('[TipCardView] 错误：调试加载板子数据失败：' + String(e));
      }
    }
  }

  // ---------- 公开接口 ----------

  /** 设置当前目标并在同一帧刷新内容（满足 0.5 秒内更新）；null 等价于 hide() */
  showFor(component: BoardComponent | null | undefined): void {
    if (!component) {
      this.hide();
      return;
    }
    this.target = component;
    this.token++;
    this.setBlock(this.aiBlock, []);
    if (!this.ready) {
      print('[TipCardView] 警告：提示卡尚未就绪，目标已记录，就绪后需再次调用 showFor');
      return;
    }
    this.fillContent(component);
    this.relayout();
    this.requestAiHint(component, this.token);
    this.applyVisible();
  }

  /** 清除目标并收起 */
  hide(): void {
    this.target = null;
    this.token++;
    this.applyVisible();
  }

  /** 手动告知烙铁是否靠近板子；调用后不再使用 ironBehavior 的自动判断 */
  setVisibleByProximity(nearBoard: boolean): void {
    this.manualNear = true;
    this.near = nearBoard === true;
    this.applyVisible();
  }

  isShown(): boolean {
    return this.shown;
  }

  getTarget(): BoardComponent | null {
    return this.target;
  }

  /** 只读：提示卡当前各文字块内容（标题、温度与烙铁头、要点、极性），供 LEAF 场景断言 */
  getContentLines(): string[] {
    const out: string[] = [];
    for (const b of [this.titleBlock, this.specBlock, this.pointsBlock, this.polarityBlock]) {
      if (b !== null) for (const l of b.lines) out.push(l);
    }
    return out;
  }

  // ---------- 内容 ----------

  private bodyEm(): number {
    return this.bodyEmCm > 0 ? this.bodyEmCm : 0.5;
  }

  private innerWidth(): number {
    const w = this.cardWidthCm > 0 ? this.cardWidthCm : 8.4;
    return w - 2 * PADDING_CM;
  }

  /** 按 resolveTip 的结果填充各文字块（折行后存入 lines，relayout 再排版） */
  private fillContent(c: BoardComponent): void {
    const tipsMap = this.tips !== null ? this.tips.tips : {};
    const lang = this.currentLanguage();
    this.lastLang = lang;
    const resolved = resolveTip(c, tipsMap, lang);
    if (resolved.missingType !== undefined) {
      // 需求 8.4：缺少该类型条目时降级显示，并输出缺失的元件类型
      print('[TipCardView] 警告：Tips_Data 缺少元件类型 "' + resolved.missingType + '" 的条目（' + c.ref + '），提示卡降级显示');
    }
    const lines = resolved.lines;
    const body = this.bodyEm();
    const inner = this.innerWidth();
    // 简报：不显示位号。首行由 resolveTip 给出 "位号 数值"，这里替换为只显示数值
    this.setBlock(this.titleBlock, this.wrap(c.value, inner, this.titleBlock !== null ? this.titleBlock.emCm : body));

    if (resolved.missingType !== undefined) {
      this.setBlock(this.specBlock, this.wrap(lang === 'en' ? 'No soldering tips for this component type' : '暂无该类型的焊接建议', inner, body));
      this.setBlock(this.pointsBlock, []);
      this.setBlock(this.polarityBlock, []);
    } else {
      // lines[1]=温度，lines[2]=烙铁头，其后为要点，最后可能是 "极性：…"
      const spec = lines.slice(1, 3);
      let polarity = '';
      const points: string[] = [];
      for (let i = 3; i < lines.length; i++) {
        if (isPolarityLine(lines[i])) {
          polarity = lines[i];
        } else {
          points.push(lines[i]);
        }
      }
      const limit = this.maxPoints >= 0 ? Math.floor(this.maxPoints) : 2;
      const shownPoints = points.slice(0, limit);
      this.setBlock(this.specBlock, this.wrapAll(spec, inner, body));
      this.setBlock(this.pointsBlock, this.wrapAll(shownPoints.map((p) => '• ' + p), inner, body));
      this.setBlock(this.polarityBlock, polarity !== '' ? this.wrap(polarity, inner, body) : []);
    }
  }

  /** 异步请求 AI 补充一行；失败、空串或目标已变化时保持隐藏 */
  private requestAiHint(c: BoardComponent, token: number): void {
    if (isNull(this.aiHintService)) return;
    const entry: TipEntry | null = this.tips !== null ? this.tips.getEntry(c.type) ?? null : null;
    let p: Promise<string>;
    try {
      p = this.aiHintService.requestHint(c, entry);
    } catch (e) {
      print('[TipCardView] 警告：AI 提示请求异常，已忽略：' + String(e));
      return;
    }
    p.then((text: string) => {
      if (token !== this.token || this.target === null) return;
      if (typeof text !== 'string' || text === '') return;
      this.setBlock(this.aiBlock, this.wrap((this.currentLanguage() === 'en' ? 'AI: ' : 'AI：') + text, this.innerWidth(), this.bodyEm()));
      this.relayout();
    }).catch((e: unknown) => {
      print('[TipCardView] 警告：AI 提示处理失败，已忽略：' + String(e));
    });
  }

  private setBlock(b: Block | null, lines: string[]): void {
    if (b === null) return;
    b.lines = lines;
  }

  // ---------- 排版 ----------

  private makeBlock(name: string, emCm: number, color: vec4): Block {
    const obj = global.scene.createSceneObject(name);
    obj.setParent(this.root as SceneObject);
    const text = obj.createComponent('Component.Text');
    if (!isNull(this.font)) {
      text.font = this.font;
    }
    text.size = emCm * TEXT_SIZE_PER_CM;
    text.horizontalAlignment = HorizontalAlignment.Left;
    text.verticalAlignment = VerticalAlignment.Center;
    text.horizontalOverflow = HorizontalOverflow.Overflow;
    text.verticalOverflow = VerticalOverflow.Overflow;
    text.depthTest = true;
    text.twoSided = true;
    text.weight = 700;
    text.textFill.color = color;
    text.outlineSettings.enabled = true;
    text.outlineSettings.size = 0.3;
    text.outlineSettings.fill.color = COLOR_OUTLINE;
    text.setRenderOrder(ORDER_TEXT);
    obj.enabled = false;
    return { obj, text, lines: [], emCm };
  }

  /** 按文字块内容从上到下排版，并调整底板大小；原点为卡片左上角 */
  private relayout(): void {
    if (this.bgObj === null) return;
    const cardW = this.cardWidthCm > 0 ? this.cardWidthCm : 8.4;
    const inner = this.innerWidth();
    const blocks: (Block | null)[] = [this.titleBlock, this.specBlock, this.pointsBlock, this.polarityBlock, this.aiBlock];
    let y = -PADDING_CM;
    let any = false;
    for (const b of blocks) {
      if (b === null) continue;
      if (b.lines.length === 0) {
        b.obj.enabled = false;
        continue;
      }
      const h = b.lines.length * b.emCm * LINE_SPACING;
      b.text.text = b.lines.join('\n');
      b.text.layoutRect = Rect.create(-inner / 2, inner / 2, -h / 2, h / 2);
      b.obj.getTransform().setLocalPosition(new vec3(PADDING_CM + inner / 2, y - h / 2, 0.05));
      b.obj.enabled = true;
      y -= h + BLOCK_GAP_CM;
      any = true;
    }
    const total = any ? -y - BLOCK_GAP_CM + PADDING_CM : 2 * PADDING_CM;
    const bt = this.bgObj.getTransform();
    bt.setLocalPosition(new vec3(cardW / 2, -total / 2, 0));
    // 绕 X 旋转 90° 后，网格的局部 Z 对应卡片竖直方向
    bt.setLocalScale(new vec3(cardW, 1, total));
  }

  private wrapAll(items: string[], maxWidthCm: number, emCm: number): string[] {
    const out: string[] = [];
    for (const s of items) {
      for (const l of this.wrap(s, maxWidthCm, emCm)) out.push(l);
    }
    return out;
  }

  /** 按估计字宽贪心折行；"• " 开头的条目折行后续行缩进两格 */
  private wrap(text: string, maxWidthCm: number, emCm: number): string[] {
    const maxUnits = maxWidthCm / emCm;
    const hanging = text.indexOf('• ') === 0 ? '  ' : '';
    const lines: string[] = [];
    let cur = '';
    let width = 0;
    for (const ch of text) {
      const w = ch.charCodeAt(0) > 255 ? 1 : LATIN_WIDTH_EM;
      if (width + w > maxUnits && cur !== '') {
        lines.push(cur);
        cur = hanging;
        width = hanging.length * LATIN_WIDTH_EM;
      }
      cur += ch;
      width += w;
    }
    if (cur !== '') lines.push(cur);
    return lines;
  }

  // ---------- 可见性与跟随 ----------

  private wantVisible(): boolean {
    if (this.target === null || !this.ready) return false;
    if (this.debugShow) return true;
    if (this.currentMode() === 'device') return true;
    return this.near;
  }

  private currentMode(): 'preview' | 'device' {
    return isNull(this.inputService) ? 'preview' : this.inputService.mode;
  }

  private currentLanguage(): Language {
    return isNull(this.settings) ? 'zh' : this.settings.getLanguage();
  }

  private currentHand(): HandSide {
    return isNull(this.settings) ? 'right' : this.settings.getHand();
  }

  private wristSource(): DeviceInput | null {
    if (!isNull(this.deviceInput)) return this.deviceInput;
    if (!isNull(this.inputService) && !isNull(this.inputService.deviceInput)) return this.inputService.deviceInput;
    return null;
  }

  /** 语言或手变化后刷新（每帧检查，满足 0.5 秒内刷新） */
  private refreshIfSettingsChanged(): void {
    const hand = this.currentHand();
    if (this.lastHand !== null && hand !== this.lastHand) {
      this.lostSince = null;
      this.docked = false;
    }
    this.lastHand = hand;
    const lang = this.currentLanguage();
    if (this.lastLang !== null && lang !== this.lastLang && this.target !== null) {
      this.fillContent(this.target);
      this.relayout();
    }
    this.lastLang = lang;
  }

  private applyVisible(): void {
    const v = this.wantVisible();
    this.shown = v;
    if (this.root !== null && this.root.enabled !== v) {
      this.root.enabled = v;
    }
  }

  /** 未手动指定时，用烙铁尖的板面状态判断是否靠近板子 */
  private updateAutoProximity(): void {
    if (this.manualNear || isNull(this.ironBehavior) || this.currentMode() === 'device') return;
    const t = this.ironBehavior.getTip();
    let near = false;
    let dims: BoardDims | null = null;
    try {
      dims = getBoardDims(getActiveBoard());
    } catch (e) {
      print('[TipCardView] 错误：读取板子宽高失败，按未靠近处理：' + String(e));
    }
    if (t !== null && dims !== null) {
      const m = this.nearMarginMm >= 0 ? this.nearMarginMm : 0;
      near =
        t.xMm >= -m && t.xMm <= dims.widthMm + m &&
        t.yMm >= -m && t.yMm <= dims.heightMm + m &&
        t.heightMm <= this.nearHeightMm;
    }
    if (near !== this.near) {
      this.near = near;
      this.applyVisible();
    }
  }

  private onLateUpdate(): void {
    if (!this.ready) return;
    this.refreshIfSettingsChanged();
    this.updateAutoProximity();
    this.applyVisible();
    if (!this.shown || this.root === null) return;
    if (this.currentMode() === 'device') {
      this.followWristOrDock();
      return;
    }
    this.followIron();
  }

  /** device 模式：跟随握烙铁那只手的手腕；手部丢失超时后停靠板边 */
  private followWristOrDock(): void {
    try {
      const now = getTime();
      const src = this.wristSource();
      const wrist = src !== null ? src.getWristPosition(this.currentHand()) : null;
      const camT = WorldCameraFinderProvider.getInstance().getTransform();
      const cam = camT.getWorldPosition();
      const cardW = this.cardWidthCm > 0 ? this.cardWidthCm : 8.4;
      let right = camT.right;
      right = new vec3(right.x, 0, right.z);
      right = right.length > 0.001 ? right.normalize() : new vec3(1, 0, 0);

      let target: vec3;
      if (wrist !== null) {
        this.lostSince = null;
        this.docked = false;
        // 右手：卡片在手腕左侧（卡片右边缘离手腕 wristSideOffsetCm）；左手：在右侧
        const gap = this.wristSideOffsetCm >= 0 ? this.wristSideOffsetCm : 0;
        const dx = this.currentHand() === 'right' ? -(gap + cardW) : gap;
        target = wrist.add(right.uniformScale(dx)).add(new vec3(0, this.wristTopOffsetCm, 0));
      } else {
        if (this.lostSince === null) this.lostSince = now;
        const limit = this.handLostSeconds >= 0 ? this.handLostSeconds : 0.5;
        if (now - this.lostSince >= limit) this.docked = true;
        if (!this.docked) return; // 未满 0.5 秒：保持当前位置
        const anchor = !isNull(this.dockAnchor) ? this.dockAnchor : this.getSceneObject().getParent();
        if (anchor === null || isNull(anchor)) {
          print('[TipCardView] 警告：没有停靠点节点，卡片保持原位');
          return;
        }
        target = anchor.getTransform().getWorldTransform().multiplyPoint(this.dockOffsetCm);
      }
      const t = this.getSceneObject().getTransform();
      const cur = t.getWorldPosition();
      // 指数平滑，减轻手腕抖动；初次或距离很远时直接到位
      const far = target.sub(cur).length > 60;
      const k = far ? 1 : 1 - Math.exp(-12 * getDeltaTime());
      const pos = cur.add(target.sub(cur).uniformScale(k));
      t.setWorldPosition(pos);
      const toCam = cam.sub(pos);
      if (toCam.length > 0.001) {
        t.setWorldRotation(quat.lookAt(toCam.normalize(), vec3.up()));
      }
    } catch (e) {
      print('[TipCardView] 错误：更新手腕卡位置失败：' + String(e));
    }
  }

  /** preview 模式：挂在虚拟烙铁手柄一侧（v1 行为） */
  private followIron(): void {
    if (this.root === null || isNull(this.ironRoot)) return;
    try {
      const ironT = this.ironRoot.getTransform();
      // 手柄靠手一侧的定位点（世界坐标）
      const anchor = ironT.getWorldTransform().multiplyPoint(new vec3(0, this.anchorAlongHandleCm, 0));
      const camT = WorldCameraFinderProvider.getInstance().getTransform();
      const cam = camT.getWorldPosition();
      // 取相机右向的水平分量，保证卡片始终在用户视角的手柄右侧
      let right = camT.right;
      right = new vec3(right.x, 0, right.z);
      right = right.length > 0.001 ? right.normalize() : new vec3(1, 0, 0);
      // 卡片左边缘至少离开手柄表面 0.5 厘米
      const side = Math.max(HANDLE_RADIUS_CM + 0.5, this.sideOffsetCm);
      // 烙铁在视野右半边时卡片放在手柄左侧，在左半边时放右侧，保证卡片留在视野内（带迟滞避免来回跳）
      const camX = anchor.sub(cam).dot(right);
      if (camX > 1.5) this.sideSign = -1;
      else if (camX < -1.5) this.sideSign = 1;
      const cardW = this.cardWidthCm > 0 ? this.cardWidthCm : 8.4;
      const offset = this.sideSign > 0 ? side : -(side + cardW);
      const pos = anchor.add(right.uniformScale(offset)).add(new vec3(0, this.topOffsetCm, 0));
      const t = this.getSceneObject().getTransform();
      t.setWorldPosition(pos);
      // 朝向用户：与 VirtualIronBehavior 的后备按钮使用同一做法
      const toCam = cam.sub(pos);
      if (toCam.length > 0.001) {
        t.setWorldRotation(quat.lookAt(toCam.normalize(), vec3.up()));
      }
    } catch (e) {
      print('[TipCardView] 错误：更新提示卡位置失败：' + String(e));
    }
  }
}

