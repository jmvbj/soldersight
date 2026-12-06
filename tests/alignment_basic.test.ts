// 对齐几何最小自检：手算例子（50×30 mm 板，角点 (0,0,0)、(5,0,3) cm，法线 +Y）
import { poseFromCorners, uvToWorld, PinchHit, AlignmentPose } from '../Assets/SolderSight/logic/alignment';
import { stepFlow, FlowState } from '../Assets/SolderSight/logic/alignmentFlow';

const up = { x: 0, y: 1, z: 0 };
const hit = (x: number, y: number, z: number): PinchHit => ({ point: { x, y, z }, normal: up });
const near = (a: number, b: number) => expect(a).toBeCloseTo(b, 6);

describe('poseFromCorners 手算校验', () => {
  it('50×30 板、法线 +Y：xAxis=+X、zAxis=+Z，两角点被还原', () => {
    const r = poseFromCorners(hit(0, 0, 0), hit(5, 0, 3), 50, 30);
    expect(r.ok).toBe(true);
    if (r.ok !== true) return;
    const pose = (r as { ok: true; pose: AlignmentPose }).pose;
    near(pose.xAxis.x, 1);
    near(pose.xAxis.z, 0);
    near(pose.zAxis.z, 1);
    near(pose.center.x, 2.5);
    near(pose.center.z, 1.5);
    // 对角线 sqrt(50²+30²)*0.1=5.831 cm，实际 sqrt(5²+3²)=5.831 cm，比值 1
    near(pose.ratio, 1);
    const a = uvToWorld(pose, 0, 0, 50, 30);
    const b = uvToWorld(pose, 1, 1, 50, 30);
    near(a.x, 0); near(a.z, 0);
    near(b.x, 5); near(b.z, 3);
  });

  it('缩放阈值：0.85 太小，1.15 太大，不抛出', () => {
    const diag = Math.sqrt(50 * 50 + 30 * 30) * 0.1;
    const at = (k: number) => poseFromCorners(hit(0, 0, 0), hit(k * diag, 0, 0), 50, 30);
    expect(at(0.85)).toMatchObject({ ok: false, reason: 'too_small' });
    expect(at(1.15)).toMatchObject({ ok: false, reason: 'too_large' });
    expect(at(0.9).ok).toBe(true);
    expect(at(1.1).ok).toBe(true);
  });

  it('非法输入返回失败原因', () => {
    expect(poseFromCorners(hit(NaN, 0, 0), hit(5, 0, 3), 50, 30)).toMatchObject({ ok: false, reason: 'invalid_input' });
    expect(poseFromCorners(hit(0, 0, 0), hit(0.5, 0, 0.5), 50, 30)).toMatchObject({ ok: false, reason: 'points_too_close' });
    expect(poseFromCorners(hit(0, 0, 0), hit(5, 2, 3), 50, 30)).toMatchObject({ ok: false, reason: 'not_same_plane' });
    expect(poseFromCorners(hit(0, 0, 0), hit(5, 0, 3), 0, 30)).toMatchObject({ ok: false, reason: 'invalid_input' });
  });
});

describe('stepFlow 基本转移', () => {
  it('两次捏合成功对齐；失败回到 await_first 且含比值；realign、restore', () => {
    let s: FlowState = { kind: 'await_first' };
    let r = stepFlow(s, { type: 'pinch', hit: hit(0, 0, 0) }, 50, 30);
    expect(r.state.kind).toBe('await_second');
    r = stepFlow(r.state, { type: 'pinch', hit: hit(5, 0, 3) }, 50, 30);
    expect(r.state.kind).toBe('aligned');
    const pose = (r.state as { kind: 'aligned'; pose: any }).pose;

    r = stepFlow(r.state, { type: 'realign' }, 50, 30);
    expect(r.state.kind).toBe('await_first');
    r = stepFlow(r.state, { type: 'pinch', hit: hit(0, 0, 0) }, 50, 30);
    r = stepFlow(r.state, { type: 'pinch', hit: hit(2, 0, 0) }, 50, 30);
    expect(r.state.kind).toBe('await_first');
    expect(r.failure).toBe('too_small');
    expect(r.message).toMatch(/ratio 0\.\d\d/);

    r = stepFlow({ kind: 'await_first' }, { type: 'restore', pose }, 50, 30);
    expect(r.state.kind).toBe('aligned');
  });
});
