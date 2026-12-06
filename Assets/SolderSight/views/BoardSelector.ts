// BoardSelector：板子选择控件（任务 22.1，需求 19.6、19.7、19.8、20.3、20.4、20.5）
//
// 显示内容（竖直排列的大按钮，只显示当前适用的行）：
//   - 内置示例板：SAMPLE_BOARDS 每块一行（esp-50、demo-small）；当前板子行高亮为绿色。
//   - 最近云端板子：本次会话内加载过的云端板子（"Cloud 短码"），点击直接切回，不再请求网络。
//   - Reload 短码：上次会话最近一次成功的短码，一键重载（仅在本次会话尚未加载云端板子时显示）。
//   - Enter code：弹出屏幕键盘输入 6 位短码，回车提交（预览器中用电脑键盘输入）。
//   - DEMK23：预设短码按钮（预览器键盘不可用时的后备；Mock_Source 对它返回 demo-small）。
//   云端相关三行（Reload / Enter code / DEMK23）只在 RemoteBoardService.isCloudEntryVisible() 为 true 时出现；
//   真机未配置 Remote_Config 时隐藏，只剩示例板与最近板子（需求 19.8）。
//   面板上方一行状态文字：显示 RemoteBoardService 的提示（"Invalid code" / "Could not load board, using current board" 等），
//   4 秒后消失；当前板子来自 Mock_Source 时常驻显示 "Demo source"。
//
// 切换板子：点击示例板行 → ActiveBoard.setActiveBoard(board)，MainController 等视图据此重建并要求重新对齐。
// UI 规范（IK 可达性）：每行是 Box 网格 + 碰撞体 + IK Interactable + 文字，竖直放置、只绕竖直轴转向用户；
// 按钮默认 6 × 2.4 cm（不小于 3 × 2 cm），行距不小于高度的 1.5 倍。
// 位置：@input panelOffsetCm（相对本节点的局部坐标，第一行中心）；具体位置在任务 22.2 的场景中调整，
// 应放在默认视野内且不遮挡板面（本节点建议挂在 BoardRoot 下板边之外）。
//
// 生命周期：onAwake 只绑定事件；创建组件在 OnStartEvent 之后。所有 catch 均输出日志。

import { Interactable } from 'InteractionKit.lspkg/Components/Interaction/Interactable/Interactable';
import WorldCameraFinderProvider from 'InteractionKit.lspkg/Providers/CameraProvider/WorldCameraFinderProvider';
import { SAMPLE_BOARDS } from '../data/sample_boards';
import { getActiveBoard, setActiveBoard, subscribeBoardChanged } from './ActiveBoard';
import { RemoteBoardService } from './RemoteBoardService';
import { MOCK_PRESET_CODE, DEMO_SOURCE_LABEL } from './MockSource';

const TAG = '[BoardSelector]';
const TEXT_SIZE_PER_CM = 43.886;

/** 可达性下限 3 × 2 cm */
const MIN_W_CM = 3;
const MIN_H_CM = 2;
const DEFAULT_W_CM = 6;
const DEFAULT_H_CM = 2.4;
const DEPTH_CM = 1.2;
/** 提示文字显示秒数 */
const STATUS_SHOW_S = 4;

const COLOR_NORMAL = new vec4(0.2, 0.35, 0.6, 1);
const COLOR_ACTIVE = new vec4(0.15, 0.55, 0.3, 1);
const COLOR_CLOUD = new vec4(0.45, 0.3, 0.6, 1);

interface Row {
  id: string;
  root: SceneObject;
  material: Material;
  text: Text;
  /** 当前是否应显示 */
  visible: () => boolean;
  /** 当前文字 */
  label: () => string;
  /** 是否是当前板子（高亮） */
  active: () => boolean;
  baseColor: vec4;
}

@component
export class BoardSelector extends BaseScriptComponent {
  @input
  @allowUndefined
  @hint('RemoteBoardService：云端加载与最近板子；留空则只提供内置示例板，不显示云端相关行')
  remote: RemoteBoardService;

  @input
  @allowUndefined
  @hint('Assets/Box.mesh：按钮外观；留空则不创建按钮')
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
  @hint('按钮宽度（厘米），不小于 3；非法值回退 6')
  widthCm: number = DEFAULT_W_CM;

  @input
  @hint('按钮高度（厘米），不小于 2；非法值回退 2.4')
  heightCm: number = DEFAULT_H_CM;

  @input
  @hint('面板（第一行中心）相对本节点的局部位置（厘米）；在场景中调整，应在默认视野内且不遮挡板面')
  panelOffsetCm: vec3 = new vec3(0, 3, 0);

  @input
  @hint('相邻按钮中心距（厘米），不小于高度的 1.5 倍；非法值回退为高度 × 1.5')
  spacingCm: number = 3.6;

  private rows: Row[] = [];
  private statusObj: SceneObject | null = null;
  private statusText: Text | null = null;
  private statusMsg: string = '';
  private statusLeftS: number = 0;
  private spacing: number = 3.6;
  private w: number = DEFAULT_W_CM;
  private h: number = DEFAULT_H_CM;
  private ready: boolean = false;
  private panelVisible: boolean = true;
  /** 键盘输入中的文本 */
  private typed: string = '';

  onAwake(): void {
    this.createEvent('OnStartEvent').bind(() => this.onStart());
    this.createEvent('UpdateEvent').bind(() => this.onUpdate());
    this.createEvent('LateUpdateEvent').bind(() => this.faceUser());
  }

  private onStart(): void {
    if (isNull(this.boxMesh) || isNull(this.material)) {
      print(TAG + ' 警告：boxMesh 或 material 未连接，不创建板子选择按钮（仍可通过接口切换板子）');
      return;
    }
    try {
      this.build();
      this.ready = true;
      subscribeBoardChanged(() => this.refresh());
      if (!isNull(this.remote)) {
        this.remote.onStatus.add((msg: string) => this.showStatus(msg));
        this.remote.onLoaded.add(() => this.refresh());
      } else {
        print(TAG + ' 提示：remote 未连接，只提供内置示例板');
      }
      this.refresh();
      print(TAG + ' 就绪：' + this.getVisibleLabels().join('、'));
    } catch (e) {
      print(TAG + ' 错误：创建板子选择按钮失败：' + String(e));
    }
  }

  // ---------- 公开接口 ----------

  /** 切换到内置示例板；未知 id 返回 false */
  selectSample(id: string): boolean {
    const s = SAMPLE_BOARDS.find((b) => b.id === id);
    if (s === undefined) {
      print(TAG + ' 警告：未知示例板 ' + String(id));
      return false;
    }
    if (getActiveBoard() === s.board) return true;
    setActiveBoard(s.board);
    this.showStatus(s.name);
    return true;
  }

  /** 以短码加载云端板子（等同输入短码并确认）；没有 remote 时提示失败 */
  async submitCode(raw: string): Promise<boolean> {
    if (isNull(this.remote)) {
      print(TAG + ' 警告：remote 未连接，无法加载云端板子');
      return false;
    }
    return this.remote.loadByCode(raw);
  }

  setPanelVisible(visible: boolean): void {
    this.panelVisible = visible === true;
    this.refresh();
  }

  /** 只读：当前显示的按钮文字（供 LEAF 断言） */
  getVisibleLabels(): string[] {
    const out: string[] = [];
    for (const r of this.rows) if (this.panelVisible && r.visible()) out.push(r.label());
    return out;
  }

  /** 只读：当前提示文字（含 Demo source 标记） */
  getStatusText(): string {
    return this.statusText !== null ? this.statusText.text : this.statusMsg;
  }

  // ---------- 构建 ----------

  private build(): void {
    this.w = isFinite(this.widthCm) && this.widthCm >= MIN_W_CM ? this.widthCm : DEFAULT_W_CM;
    this.h = isFinite(this.heightCm) && this.heightCm >= MIN_H_CM ? this.heightCm : DEFAULT_H_CM;
    if (this.w !== this.widthCm || this.h !== this.heightCm) {
      print(TAG + ' 警告：按钮尺寸 ' + this.widthCm + ' × ' + this.heightCm + ' 低于 3 × 2 cm 或非法，已回退为 ' + this.w + ' × ' + this.h);
    }
    const minSpacing = this.h * 1.5;
    this.spacing = isFinite(this.spacingCm) && this.spacingCm >= minSpacing ? this.spacingCm : minSpacing;

    // 提示文字（不是按钮）
    const so = global.scene.createSceneObject('BoardSelectorStatus');
    so.setParent(this.sceneObject);
    const st = so.createComponent('Component.Text') as Text;
    if (!isNull(this.font)) st.font = this.font;
    st.size = this.h * 0.2 * TEXT_SIZE_PER_CM;
    st.horizontalAlignment = HorizontalAlignment.Center;
    st.verticalAlignment = VerticalAlignment.Center;
    st.horizontalOverflow = HorizontalOverflow.Overflow;
    st.verticalOverflow = VerticalOverflow.Overflow;
    st.textFill.color = new vec4(1, 1, 1, 1);
    st.outlineSettings.enabled = true;
    st.outlineSettings.size = 0.3;
    st.outlineSettings.fill.color = new vec4(0, 0, 0, 1);
    st.setRenderOrder(60);
    this.statusObj = so;
    this.statusText = st;

    // 内置示例板
    for (const s of SAMPLE_BOARDS) {
      this.addRow(
        'sample:' + s.id,
        COLOR_NORMAL,
        () => true,
        () => s.name,
        () => getActiveBoard() === s.board,
        () => this.selectSample(s.id),
      );
    }
    // 最近云端板子（本次会话）
    this.addRow(
      'recent',
      COLOR_CLOUD,
      () => !isNull(this.remote) && this.remote.getRecent() !== null,
      () => {
        const r = isNull(this.remote) ? null : this.remote.getRecent();
        return r === null ? '' : 'Cloud ' + r.code;
      },
      () => {
        const r = isNull(this.remote) ? null : this.remote.getRecent();
        return r !== null && getActiveBoard() === r.board;
      },
      () => {
        if (!isNull(this.remote)) this.remote.activateRecent();
      },
    );
    // 上次会话的短码一键重载
    this.addRow(
      'reload',
      COLOR_CLOUD,
      () => this.cloudVisible() && this.remote.getRecent() === null && this.remote.getLastCode() !== null,
      () => {
        const c = isNull(this.remote) ? null : this.remote.getLastCode();
        return c === null ? '' : 'Reload ' + c;
      },
      () => false,
      () => {
        if (!isNull(this.remote)) void this.remote.reloadLast();
      },
    );
    // 输入短码
    this.addRow('enter', COLOR_CLOUD, () => this.cloudVisible(), () => 'Enter code', () => false, () => this.openKeyboard());
    // 预设短码（预览器键盘不可用时的后备）
    this.addRow(
      'preset',
      COLOR_CLOUD,
      // 已有同短码的 Cloud / Reload 行时不重复显示，保持面板行数最少（避免最下一行落到桌面以下）
      () => {
        if (!this.cloudVisible()) return false;
        const rec = this.remote.getRecent();
        if (rec !== null && rec.code === MOCK_PRESET_CODE) return false;
        return rec !== null || this.remote.getLastCode() !== MOCK_PRESET_CODE;
      },
      () => MOCK_PRESET_CODE,
      () => false,
      () => {
        if (!isNull(this.remote)) void this.remote.loadByCode(MOCK_PRESET_CODE);
      },
    );
  }

  private cloudVisible(): boolean {
    return !isNull(this.remote) && this.remote.isCloudEntryVisible();
  }

  private addRow(
    id: string,
    color: vec4,
    visible: () => boolean,
    label: () => string,
    active: () => boolean,
    onPress: () => void,
  ): void {
    const root = global.scene.createSceneObject('BoardRow_' + id);
    root.setParent(this.sceneObject);

    const body = global.scene.createSceneObject('Body');
    body.setParent(root);
    body.getTransform().setLocalScale(new vec3(this.w, this.h, DEPTH_CM));
    const visual = body.createComponent('Component.RenderMeshVisual') as RenderMeshVisual;
    visual.mesh = this.boxMesh;
    const mat = this.material.clone();
    mat.mainPass.baseColor = color;
    visual.mainMaterial = mat;

    // 碰撞体与 Interactable 在父节点（单位缩放），尺寸为实际厘米
    const collider = root.createComponent('Physics.ColliderComponent') as ColliderComponent;
    const shape = Shape.createBoxShape();
    shape.size = new vec3(this.w, this.h, DEPTH_CM);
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

    const labelObj = global.scene.createSceneObject('Label');
    labelObj.setParent(root);
    labelObj.getTransform().setLocalPosition(new vec3(0, 0, DEPTH_CM / 2 + 0.05));
    const text = labelObj.createComponent('Component.Text') as Text;
    if (!isNull(this.font)) text.font = this.font;
    text.size = this.h * 0.3 * TEXT_SIZE_PER_CM;
    text.horizontalAlignment = HorizontalAlignment.Center;
    text.verticalAlignment = VerticalAlignment.Center;
    text.horizontalOverflow = HorizontalOverflow.Overflow;
    text.verticalOverflow = VerticalOverflow.Overflow;
    text.textFill.color = new vec4(1, 1, 1, 1);
    text.setRenderOrder(60);

    this.rows.push({ id, root, material: mat, text, visible, label, active, baseColor: color });
  }

  // ---------- 刷新 ----------

  /** 按当前状态刷新每行的显示、文字、高亮，并把可见行从上到下紧凑排列 */
  private refresh(): void {
    if (!this.ready) return;
    try {
      const o = this.panelOffsetCm;
      let i = 0;
      for (const r of this.rows) {
        const show = this.panelVisible && r.visible();
        r.root.enabled = show;
        if (!show) continue;
        r.root.getTransform().setLocalPosition(new vec3(o.x, o.y - this.spacing * i, o.z));
        r.text.text = r.label();
        r.material.mainPass.baseColor = r.active() ? COLOR_ACTIVE : r.baseColor;
        i++;
      }
      if (this.statusObj !== null) {
        this.statusObj.getTransform().setLocalPosition(new vec3(o.x, o.y + this.spacing * 0.9, o.z));
      }
      this.refreshStatusText();
    } catch (e) {
      print(TAG + ' 错误：刷新板子选择按钮失败：' + String(e));
    }
  }

  private showStatus(msg: string): void {
    this.statusMsg = msg;
    this.statusLeftS = STATUS_SHOW_S;
    this.refresh();
  }

  /** 提示文字 = 临时提示（若有） + 常驻的 Demo source 标记（若当前板子来自 Mock_Source） */
  private refreshStatusText(): void {
    if (this.statusText === null || this.statusObj === null) return;
    const lines: string[] = [];
    if (this.statusLeftS > 0 && this.statusMsg.length > 0) lines.push(this.statusMsg);
    const demo = !isNull(this.remote) && this.remote.isDemoSourceActive();
    if (demo && lines.indexOf(DEMO_SOURCE_LABEL) < 0) lines.push(DEMO_SOURCE_LABEL);
    this.statusText.text = lines.join('\n');
    this.statusObj.enabled = this.panelVisible && lines.length > 0;
  }

  private onUpdate(): void {
    if (!this.ready || this.statusLeftS <= 0) return;
    this.statusLeftS -= Math.min(0.1, getDeltaTime());
    if (this.statusLeftS <= 0) {
      this.statusLeftS = 0;
      this.refreshStatusText();
    }
  }

  // ---------- 键盘输入 ----------

  /** 弹出屏幕键盘输入短码；预览器中用电脑键盘输入，回车提交。键盘不可用时只记日志（可用 DEMK23 按钮代替） */
  private openKeyboard(): void {
    if (isNull(this.remote)) return;
    try {
      require('LensStudio:TextInputModule');
      this.typed = '';
      const options = new TextInputSystem.KeyboardOptions();
      options.enablePreview = true;
      options.keyboardType = TextInputSystem.KeyboardType.Text;
      options.returnKeyType = TextInputSystem.ReturnKeyType.Done;
      options.onTextChanged = (text: string) => {
        this.typed = text;
        this.showStatus('Code: ' + text);
      };
      options.onReturnKeyPressed = () => {
        const code = this.typed;
        try {
          global.textInputSystem.dismissKeyboard();
        } catch (e) {
          print(TAG + ' 警告：关闭键盘失败：' + String(e));
        }
        void this.remote.loadByCode(code);
      };
      options.onError = (error: number, description: string) => {
        print(TAG + ' 错误：键盘错误 ' + error + '：' + description + '；可用 ' + MOCK_PRESET_CODE + ' 按钮代替');
      };
      global.textInputSystem.requestKeyboard(options);
    } catch (e) {
      print(TAG + ' 警告：键盘不可用，请改用 ' + MOCK_PRESET_CODE + ' 按钮：' + String(e));
      this.showStatus('Keyboard unavailable');
    }
  }

  // ---------- 朝向 ----------

  /** 每帧让按钮与提示文字正面（+Z）绕竖直轴转向用户，保持竖直不倾斜 */
  private faceUser(): void {
    if (!this.ready || !this.panelVisible) return;
    try {
      const cam = WorldCameraFinderProvider.getInstance().getTransform().getWorldPosition();
      const turn = (obj: SceneObject): void => {
        const t = obj.getTransform();
        const p = t.getWorldPosition();
        const flat = new vec3(cam.x - p.x, 0, cam.z - p.z);
        if (flat.length > 0.001) t.setWorldRotation(quat.lookAt(flat.normalize(), vec3.up()));
      };
      for (const r of this.rows) if (r.root.enabled) turn(r.root);
      if (this.statusObj !== null && this.statusObj.enabled) turn(this.statusObj);
    } catch (e) {
      print(TAG + ' 错误：更新面板朝向失败：' + String(e));
    }
  }
}
