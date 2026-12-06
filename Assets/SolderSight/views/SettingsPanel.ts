// SettingsPanel：设置面板（v2 需求 6.8、15.2、16.6 之外的 Hand_Side 设置；任务 15.1）
//
// 设置项（缺省值见需求 6.3、15.2、17.4）：
//   Language       en / zh，默认 en
//   Hand_Side      left / right，默认 right
//   Show reference 位号开关，默认关
// 持久化：键 soldersight.settings，JSON {language, hand, showRef}；记录缺失或非法时用缺省值；存储不可用时降级为只保存在内存。
//
// 对外接口：
//   getLanguage() / getHand() / getShowReference()   读取当前值（首次调用时自动从存储加载，不依赖脚本启动顺序）
//   setLanguage(l) / setHand(h) / setShowReference(on)   程序化修改（与按钮点击走同一路径）
//   onLanguageChanged: PublicApi<Language>、onHandChanged: PublicApi<HandSide>、onShowReferenceChanged: PublicApi<boolean>
//       值真正变化时同步触发（订阅者在同一帧内刷新，满足 0.5 秒内刷新的要求）
//   setPanelVisible(visible)
// 语言切换后提示卡的刷新由订阅方负责（任务 16.1 改造 TipCardView）；Show reference 由 MainController 转发给 OverlayView。
//
// UI：运行时创建三个大按钮（Box 网格 + 碰撞体 + IK Interactable + 文字），做法同 StepButtons：
//   - 竖直放置，只绕竖直轴转向用户，不倾斜；按钮默认 7 × 3 cm（不小于 3 × 2 cm），竖直排列、中心距为高度的 1.5 倍；
//   - 面板位置由 @input panelOffsetCm（相对本节点的局部坐标）决定；具体位置在任务 15.2 的场景中调整，
//     应放在默认视野内且不遮挡板面（本节点建议挂在 BoardRoot 下板边之外）。
//
// 生命周期：onAwake 只绑定事件；创建组件在 OnStartEvent 之后。所有 catch 均输出日志。

import { Interactable } from 'InteractionKit.lspkg/Components/Interaction/Interactable/Interactable';
import WorldCameraFinderProvider from 'InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider';
import Event, { PublicApi } from 'InteractionKit.lspkg/Utils/Event';
import { Language } from '../logic/types';
import { KeyValueStore } from '../logic/progressStore';
import { createPersistentStore } from './PersistentStore';

const TAG = '[SettingsPanel]';
const TEXT_SIZE_PER_CM = 43.886;
export const SETTINGS_KEY = 'soldersight.settings';

export type HandSide = 'left' | 'right';

export interface Settings {
  language: Language;
  hand: HandSide;
  showRef: boolean;
}

export const DEFAULT_SETTINGS: Settings = { language: 'en', hand: 'right', showRef: false };

/** 解析设置记录；整体非法返回缺省值，单个字段非法只回退该字段；不抛出 */
export function parseSettings(text: string | null): Settings {
  const out: Settings = { language: DEFAULT_SETTINGS.language, hand: DEFAULT_SETTINGS.hand, showRef: DEFAULT_SETTINGS.showRef };
  if (typeof text !== 'string' || text.length === 0) return out;
  let o: unknown = null;
  try {
    o = JSON.parse(text);
  } catch (e) {
    print(TAG + ' 警告：设置记录无法解析，使用缺省值：' + String(e));
    return out;
  }
  if (typeof o !== 'object' || o === null || Array.isArray(o)) return out;
  const r = o as Record<string, unknown>;
  if (r.language === 'en' || r.language === 'zh') out.language = r.language;
  if (r.hand === 'left' || r.hand === 'right') out.hand = r.hand;
  if (typeof r.showRef === 'boolean') out.showRef = r.showRef;
  return out;
}

export function serializeSettings(s: Settings): string {
  return JSON.stringify({ language: s.language, hand: s.hand, showRef: s.showRef });
}

/** 需求 11.7 同级别的可达性下限：3 × 2 cm */
const MIN_W_CM = 3;
const MIN_H_CM = 2;
const DEFAULT_W_CM = 7;
const DEFAULT_H_CM = 3;
const DEPTH_CM = 1.2;

type RowId = 'language' | 'hand' | 'showRef';

interface RowVis {
  id: RowId;
  root: SceneObject;
  material: Material;
  text: Text;
}

const COLOR_ROW = new vec4(0.2, 0.35, 0.6, 1);

@component
export class SettingsPanel extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint('Assets/Box.mesh：按钮外观；留空则只提供设置与事件，不创建按钮')
  boxMesh: RenderMesh;

  @input
  @allowUndefined
  @hint('无光照材质（OverlayMaterial），运行时克隆并上色；留空则不创建按钮')
  material: Material;

  @input
  @allowUndefined
  @hint('可选：按钮文字字体')
  font: Font;

  @input
  @hint('按钮宽度（厘米），不小于 3；非法值回退 7')
  widthCm: number = DEFAULT_W_CM;

  @input
  @hint('按钮高度（厘米），不小于 2；非法值回退 3')
  heightCm: number = DEFAULT_H_CM;

  @input
  @hint('面板（第一个按钮中心）相对本节点的局部位置（厘米）；在场景中调整，应在默认视野内且不遮挡板面')
  panelOffsetCm: vec3 = new vec3(0, 3, 0);

  @input
  @hint('相邻按钮中心距（厘米），不小于高度的 1.5 倍；非法值回退为高度 × 1.5')
  spacingCm: number = 4.5;

  private readonly languageEvent: Event<Language> = new Event<Language>();
  readonly onLanguageChanged: PublicApi<Language> = this.languageEvent.publicApi();
  private readonly handEvent: Event<HandSide> = new Event<HandSide>();
  readonly onHandChanged: PublicApi<HandSide> = this.handEvent.publicApi();
  private readonly showRefEvent: Event<boolean> = new Event<boolean>();
  readonly onShowReferenceChanged: PublicApi<boolean> = this.showRefEvent.publicApi();

  private settings: Settings = { language: 'en', hand: 'right', showRef: false };
  private loaded: boolean = false;
  private store: KeyValueStore | null = null;
  private rows: RowVis[] = [];
  private ready: boolean = false;
  private panelVisible: boolean = true;

  onAwake(): void {
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('LateUpdateEvent').bind(() => this.faceUser());
  }

  private onStart(): void {
    this.ensureLoaded();
    if (isNull(this.boxMesh) || isNull(this.material)) {
      print(TAG + ' 警告：boxMesh 或 material 未连接，不创建设置按钮（仍可通过接口读写设置）');
      return;
    }
    try {
      this.build();
      this.ready = true;
      this.refreshLabels();
      this.applyVisibility();
      print(TAG + ' 就绪：语言 ' + this.settings.language + '，手 ' + this.settings.hand + '，位号 ' + this.settings.showRef);
    } catch (e) {
      print(TAG + ' 错误：创建设置按钮失败：' + String(e));
    }
  }

  // ---------- 公开接口 ----------

  getLanguage(): Language {
    this.ensureLoaded();
    return this.settings.language;
  }

  getHand(): HandSide {
    this.ensureLoaded();
    return this.settings.hand;
  }

  getShowReference(): boolean {
    this.ensureLoaded();
    return this.settings.showRef;
  }

  setLanguage(lang: Language): void {
    this.ensureLoaded();
    if (lang !== 'en' && lang !== 'zh') {
      print(TAG + ' 警告：非法语言 ' + String(lang) + '，已忽略');
      return;
    }
    if (lang === this.settings.language) return;
    this.settings.language = lang;
    this.afterChange();
    this.notify(() => this.languageEvent.invoke(lang), 'onLanguageChanged');
  }

  setHand(hand: HandSide): void {
    this.ensureLoaded();
    if (hand !== 'left' && hand !== 'right') {
      print(TAG + ' 警告：非法手 ' + String(hand) + '，已忽略');
      return;
    }
    if (hand === this.settings.hand) return;
    this.settings.hand = hand;
    this.afterChange();
    this.notify(() => this.handEvent.invoke(hand), 'onHandChanged');
  }

  setShowReference(on: boolean): void {
    this.ensureLoaded();
    const v = on === true;
    if (v === this.settings.showRef) return;
    this.settings.showRef = v;
    this.afterChange();
    this.notify(() => this.showRefEvent.invoke(v), 'onShowReferenceChanged');
  }

  setPanelVisible(visible: boolean): void {
    this.panelVisible = visible === true;
    this.applyVisibility();
  }

  // ---------- 内部：加载与保存 ----------

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.store = createPersistentStore('SettingsPanel');
    if (this.store === null) return;
    try {
      this.settings = parseSettings(this.store.getString(SETTINGS_KEY));
    } catch (e) {
      print(TAG + ' 错误：读取设置失败，使用缺省值：' + String(e));
      this.settings = { language: DEFAULT_SETTINGS.language, hand: DEFAULT_SETTINGS.hand, showRef: DEFAULT_SETTINGS.showRef };
    }
  }

  private afterChange(): void {
    this.refreshLabels();
    if (this.store === null) return;
    try {
      this.store.putString(SETTINGS_KEY, serializeSettings(this.settings));
    } catch (e) {
      print(TAG + ' 错误：保存设置失败，本次会话继续：' + String(e));
    }
  }

  private notify(fn: () => void, name: string): void {
    try {
      fn();
    } catch (e) {
      print(TAG + ' 错误：' + name + ' 订阅者抛出异常：' + String(e));
    }
  }

  // ---------- 内部：UI ----------

  private build(): void {
    const w = isFinite(this.widthCm) && this.widthCm >= MIN_W_CM ? this.widthCm : DEFAULT_W_CM;
    const h = isFinite(this.heightCm) && this.heightCm >= MIN_H_CM ? this.heightCm : DEFAULT_H_CM;
    if (w !== this.widthCm || h !== this.heightCm) {
      print(TAG + ' 警告：按钮尺寸 ' + this.widthCm + ' × ' + this.heightCm + ' 低于 3 × 2 cm 或非法，已回退为 ' + w + ' × ' + h);
    }
    const minSpacing = h * 1.5;
    const spacing = isFinite(this.spacingCm) && this.spacingCm >= minSpacing ? this.spacingCm : minSpacing;
    const o = this.panelOffsetCm;
    // 竖直排列：第一个按钮在最上，其余向下
    this.addRow('language', COLOR_ROW, new vec3(o.x, o.y, o.z), w, h, () => this.setLanguage(this.settings.language === 'en' ? 'zh' : 'en'));
    this.addRow('hand', COLOR_ROW, new vec3(o.x, o.y - spacing, o.z), w, h, () => this.setHand(this.settings.hand === 'right' ? 'left' : 'right'));
    this.addRow('showRef', COLOR_ROW, new vec3(o.x, o.y - spacing * 2, o.z), w, h, () => this.setShowReference(!this.settings.showRef));
  }

  private addRow(id: RowId, color: vec4, pos: vec3, w: number, h: number, onPress: () => void): void {
    const root = global.scene.createSceneObject('SettingsRow_' + id);
    root.setParent(this.sceneObject);
    root.getTransform().setLocalPosition(pos);

    const body = global.scene.createSceneObject('Body');
    body.setParent(root);
    body.getTransform().setLocalScale(new vec3(w, h, DEPTH_CM));
    const visual = body.createComponent('Component.RenderMeshVisual') as RenderMeshVisual;
    visual.mesh = this.boxMesh;
    const mat = this.material.clone();
    mat.mainPass.baseColor = color;
    visual.mainMaterial = mat;

    // 碰撞体与 Interactable 在父节点（单位缩放），尺寸为实际厘米
    const collider = root.createComponent('Physics.ColliderComponent') as ColliderComponent;
    const shape = Shape.createBoxShape();
    shape.size = new vec3(w, h, DEPTH_CM);
    collider.shape = shape;
    const it = root.createComponent(Interactable.getTypeName()) as Interactable;
    it.targetingMode = 3;
    it.onTriggerEnd.add(() => {
      try {
        print(TAG + ' 点击：' + id);
        onPress();
      } catch (e) {
        print(TAG + ' 错误：处理 ' + id + ' 点击失败：' + String(e));
      }
    });

    const label = global.scene.createSceneObject('Label');
    label.setParent(root);
    label.getTransform().setLocalPosition(new vec3(0, 0, DEPTH_CM / 2 + 0.05));
    const text = label.createComponent('Component.Text') as Text;
    if (!isNull(this.font)) text.font = this.font;
    text.size = h * 0.26 * TEXT_SIZE_PER_CM;
    text.horizontalAlignment = HorizontalAlignment.Center;
    text.verticalAlignment = VerticalAlignment.Center;
    text.horizontalOverflow = HorizontalOverflow.Overflow;
    text.verticalOverflow = VerticalOverflow.Overflow;
    text.textFill.color = new vec4(1, 1, 1, 1);
    text.setRenderOrder(60);

    this.rows.push({ id, root, material: mat, text });
  }

  private refreshLabels(): void {
    if (!this.ready) return;
    for (const r of this.rows) {
      switch (r.id) {
        case 'language':
          r.text.text = 'Language\n' + (this.settings.language === 'en' ? 'English' : '中文');
          break;
        case 'hand':
          r.text.text = 'Hand\n' + (this.settings.hand === 'right' ? 'Right' : 'Left');
          break;
        case 'showRef':
          r.text.text = 'Show reference\n' + (this.settings.showRef ? 'ON' : 'OFF');
          break;
      }
    }
  }

  private applyVisibility(): void {
    if (!this.ready) return;
    for (const r of this.rows) r.root.enabled = this.panelVisible;
  }

  /** 每帧让按钮正面（+Z）绕竖直轴转向用户，保持竖直不倾斜 */
  private faceUser(): void {
    if (!this.ready || !this.panelVisible) return;
    try {
      const cam = WorldCameraFinderProvider.getInstance().getTransform().getWorldPosition();
      for (const r of this.rows) {
        const t = r.root.getTransform();
        const p = t.getWorldPosition();
        const flat = new vec3(cam.x - p.x, 0, cam.z - p.z);
        if (flat.length > 0.001) {
          t.setWorldRotation(quat.lookAt(flat.normalize(), vec3.up()));
        }
      }
    } catch (e) {
      print(TAG + ' 错误：更新面板朝向失败：' + String(e));
    }
  }
}
