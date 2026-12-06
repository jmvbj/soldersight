// 后备模块:与 data/tips.json 内容一致,在 JSON 资源无法加载时使用
// v1 数值经用户确认;v2 新增类型为通用经验值。修改时请同步 data/tips.json。
// 以下划线开头的键为说明字段,TipsRepository.fromObject 会跳过。

export const tipsData = {
  "_draft_notice": "v1 数值经用户确认;v2 新增类型为通用经验值(待用户审核)。实际温度以所用焊锡与烙铁为准。",
  "_temp_note": "温度按有铅焊锡(Sn63Pb37)给出;使用无铅焊锡(如 SAC305)时在此基础上提高约 20~30 °C。",
  "res_0603": {
    "temp_c": 320,
    "tip": "尖头",
    "points": [
      "先给一个焊盘上少量锡,再用镊子按住元件并焊接该端固定",
      "固定后检查元件是否贴平、居中,再焊另一端",
      "每个焊盘加热 1~2 秒,烙铁头同时接触焊盘与元件端头",
      "焊点呈光亮的小圆锥状,不要堆锡,避免立碑(墓碑)",
      "无铅焊锡需适当提高温度并略延长加热时间"
    ],
    "points_en": [
      "Tin one pad lightly, then hold the part with tweezers and solder that end to fix it",
      "Check the part sits flat and centered, then solder the other end",
      "Heat each pad for 1-2 s, touching the pad and the part terminal together",
      "A good joint is a small, shiny cone; do not pile on solder, to avoid tombstoning",
      "With lead-free solder, raise the temperature and heat slightly longer"
    ]
  },
  "cap": {
    "temp_c": 330,
    "tip": "尖头",
    "points": [
      "先给一个焊盘上少量锡,固定元件一端后再焊另一端",
      "电容端头热容量较大,加热约 2 秒,确保焊锡润湿端头",
      "焊点应光亮饱满,出现灰暗、粗糙表面说明可能虚焊,需补焊",
      "焊接后勿立即触碰,待焊点自然冷却,避免移位",
      "无铅焊锡需适当提高温度"
    ],
    "points_en": [
      "Tin one pad lightly, fix one end of the part, then solder the other end",
      "Capacitor terminals hold more heat; heat about 2 s so the solder wets the terminal",
      "A good joint is shiny and full; a dull or grainy surface suggests a cold joint, so reflow it",
      "Do not touch the part right after soldering; let the joint cool on its own to avoid shifting",
      "With lead-free solder, raise the temperature"
    ]
  },
  "diode_esd": {
    "temp_c": 330,
    "tip": "尖头",
    "points": [
      "焊接前先确认极性方向,再放置元件",
      "先焊一个引脚固定,检查方向无误后再焊其余引脚",
      "每个引脚加热不超过 3 秒,避免高温损坏器件",
      "焊锡量适中,相邻引脚之间不得连锡",
      "无铅焊锡需适当提高温度,但仍应缩短加热时间"
    ],
    "points_en": [
      "Confirm the polarity before placing the part",
      "Solder one pin to fix it, check the orientation, then solder the remaining pins",
      "Heat each pin for no more than 3 s to avoid heat damage",
      "Use a moderate amount of solder; adjacent pins must not bridge",
      "With lead-free solder, raise the temperature but still keep the heating time short"
    ],
    "polarity_note": "请对照 Overlay 上的极性标记与 1 脚位置放置;极性装反会导致保护失效或电路异常,焊接前务必核对。",
    "polarity_note_en": "Match the polarity mark and pin 1 position shown in the overlay. A reversed part can disable protection or break the circuit, so check before soldering."
  },
  "ic": {
    "temp_c": 340,
    "tip": "刀头",
    "points": [
      "先对准焊盘,焊接对角的一个引脚固定,确认对位无偏移",
      "固定后用刀头配合少量助焊剂沿引脚方向逐排拖焊",
      "拖焊速度均匀,锡量宜少,避免相邻引脚连锡",
      "出现连锡时涂助焊剂,用烙铁头或吸锡带吸除多余焊锡",
      "封装若为底部焊盘(如 LGA),烙铁无法直接加热,请核实封装后改用热风枪【需验证】",
      "无铅焊锡需适当提高温度"
    ],
    "points_en": [
      "Align the part to the pads, solder one corner pin to fix it, and confirm there is no offset",
      "Then drag-solder row by row along the pins with the chisel tip and a little flux",
      "Drag at an even speed with little solder to avoid bridging adjacent pins",
      "If pins bridge, apply flux and remove the excess with the tip or solder wick",
      "If the package has bottom-side pads (such as LGA), an iron cannot heat them directly; check the package and use hot air instead [to be verified]",
      "With lead-free solder, raise the temperature"
    ],
    "polarity_note": "请对照 Overlay 上的 1 脚标记确认方向后再焊接。",
    "polarity_note_en": "Check the pin 1 mark in the overlay to confirm the orientation before soldering."
  },
  "transistor": {
    "temp_c": 330,
    "tip": "尖头",
    "points": [
      "焊接前先确认引脚排列与方向,再放置元件",
      "先焊一个引脚固定,检查器件平整、方向正确后再焊其余引脚",
      "每个引脚加热 2~3 秒,避免长时间受热",
      "大面积散热焊盘需适当延长加热时间,确保焊锡充分润湿",
      "无铅焊锡需适当提高温度"
    ],
    "points_en": [
      "Confirm the pin layout and orientation before placing the part",
      "Solder one pin to fix it, check the part is flat and correctly oriented, then solder the other pins",
      "Heat each pin for 2-3 s and avoid prolonged heating",
      "Large heat-sink pads need a little more heating time so the solder wets fully",
      "With lead-free solder, raise the temperature"
    ],
    "polarity_note": "请对照 Overlay 上的 1 脚标记确认方向,三极管引脚装错会导致电路无法工作。",
    "polarity_note_en": "Check the pin 1 mark in the overlay to confirm the orientation. Wrong pin placement stops the circuit from working."
  },
  "connector": {
    "temp_c": 350,
    "tip": "马蹄头",
    "points": [
      "TF 卡座(U13)引脚多且间距密,适合用刀头或马蹄头拖焊",
      "先固定卡座外壳或定位引脚,确认位置与开口方向无误",
      "涂少量助焊剂,烙铁头带少量锡,沿引脚排方向匀速拖过",
      "拖焊后检查是否连锡,连锡处用助焊剂配合吸锡带清除",
      "外壳固定脚面积大、吸热快,需加热更久,保证焊锡充分润湿",
      "注意不要长时间加热塑料部分,避免卡座变形",
      "无铅焊锡需适当提高温度"
    ],
    "points_en": [
      "Connectors such as a TF card socket have many closely spaced pins; drag-solder with a chisel or horseshoe tip",
      "First fix the shell or a locating pin, and confirm the position and opening direction",
      "Apply a little flux, load the tip with a little solder, and drag along the pin row at an even speed",
      "Check for bridges after dragging; clear them with flux and solder wick",
      "Shell mounting tabs are large and absorb heat quickly; heat longer so the solder wets fully",
      "Do not heat the plastic parts for long, to avoid deforming the connector",
      "With lead-free solder, raise the temperature"
    ]
  },
  "testpoint": {
    "temp_c": 340,
    "tip": "尖头",
    "points": [
      "测试点只有一个焊盘,上少量锡形成光亮的小锡丘即可",
      "加热 1~2 秒,待焊锡润湿整个焊盘后立即撤离烙铁",
      "锡量以不影响探针接触、不溢出相邻焊盘为准",
      "无铅焊锡需适当提高温度"
    ],
    "points_en": [
      "A test point has a single pad; apply a little solder to form a small shiny mound",
      "Heat for 1-2 s and remove the iron as soon as the solder wets the whole pad",
      "Keep the amount low enough that a probe can still make contact and solder does not reach adjacent pads",
      "With lead-free solder, raise the temperature"
    ]
  },
  "res_0402": {
    "temp_c": 320,
    "tip": "尖头",
    "points": [
      "元件很小,务必用镊子夹持,并使用细尖烙铁头与细焊锡丝(0.3~0.5 mm)",
      "先给一个焊盘上极少量锡,用镊子按住元件并焊接该端固定",
      "固定后检查元件是否居中、贴平,再焊另一端",
      "每个焊盘加热约 1 秒,时间过长易使元件移位或立碑",
      "锡量宜少,不要堆锡;建议在放大镜下检查焊点"
    ],
    "points_en": [
      "The part is tiny: hold it with tweezers, and use a fine tip and thin solder wire (0.3-0.5 mm)",
      "Tin one pad with a very small amount of solder, press the part down with tweezers and solder that end to fix it",
      "Check the part is centered and flat, then solder the other end",
      "Heat each pad for about 1 s; heating too long can shift the part or cause tombstoning",
      "Use little solder and do not pile it on; inspect the joints under magnification"
    ]
  },
  "res_0805": {
    "temp_c": 320,
    "tip": "尖头",
    "points": [
      "先给一个焊盘上少量锡,再用镊子按住元件并焊接该端固定",
      "固定后检查元件是否贴平、居中,再焊另一端",
      "每个焊盘加热 1~2 秒,烙铁头同时接触焊盘与元件端头",
      "焊点呈光亮的小圆锥状,锡量适中,避免立碑"
    ],
    "points_en": [
      "Tin one pad lightly, then hold the part with tweezers and solder that end to fix it",
      "Check the part sits flat and centered, then solder the other end",
      "Heat each pad for 1-2 s, touching the pad and the part terminal together",
      "A good joint is a small, shiny cone with a moderate amount of solder; avoid tombstoning"
    ]
  },
  "res_1206": {
    "temp_c": 330,
    "tip": "尖头",
    "points": [
      "先给一个焊盘上少量锡,再用镊子按住元件并焊接该端固定",
      "固定后检查元件是否贴平、居中,再焊另一端",
      "元件较大、端头热容量较大,每个焊盘加热约 2 秒,确保焊锡润湿端头",
      "焊点应光亮饱满;焊接后待其自然冷却,不要立即触碰"
    ],
    "points_en": [
      "Tin one pad lightly, then hold the part with tweezers and solder that end to fix it",
      "Check the part sits flat and centered, then solder the other end",
      "The part is larger and its terminals hold more heat; heat each pad for about 2 s so the solder wets the terminal",
      "A good joint is shiny and full; let it cool on its own and do not touch it right away"
    ]
  },
  "cap_1206": {
    "temp_c": 330,
    "tip": "尖头",
    "points": [
      "先给一个焊盘上少量锡,固定元件一端后再焊另一端",
      "陶瓷电容怕急冷急热与机械应力:避免长时间加热,不要用力按压或弯折电路板",
      "每个焊盘加热约 2 秒,确保焊锡润湿端头",
      "焊点应光亮饱满;焊接后待其自然冷却,不要用风吹或接触冷物体加速降温"
    ],
    "points_en": [
      "Tin one pad lightly, fix one end of the part, then solder the other end",
      "Ceramic capacitors are sensitive to thermal shock and mechanical stress: avoid prolonged heating and do not press hard on the part or flex the board",
      "Heat each pad for about 2 s so the solder wets the terminal",
      "A good joint is shiny and full; let it cool naturally and do not blow on it or touch it with a cold object"
    ]
  },
  "cap_electrolytic": {
    "temp_c": 340,
    "tip": "尖头",
    "points": [
      "电解电容有极性:壳体上有标记的一侧为负极,放置前先对照 Overlay 确认方向",
      "确认方向后再焊接;装反通电可能导致电容发热、鼓包或损坏",
      "贴片电解电容先焊一个焊盘固定,检查贴平、方向无误后再焊另一端",
      "每个焊盘加热 2~3 秒,避免长时间加热壳体和胶底座,以免损伤电容",
      "焊点应光亮饱满;焊接后待其自然冷却"
    ],
    "points_en": [
      "Electrolytic capacitors are polarized: the marked stripe on the body is the negative side; check the overlay before placing the part",
      "Confirm the orientation before soldering; a reversed capacitor can overheat, swell or be damaged when powered",
      "For surface-mount types, solder one pad first, check the part sits flat and is oriented correctly, then solder the other pad",
      "Heat each pad for 2-3 s and avoid heating the body or rubber base for long, which can damage the capacitor",
      "A good joint is shiny and full; let it cool naturally"
    ],
    "polarity_note": "壳体上有标记(条纹)的一侧为负极;请对照 Overlay 上的极性标记放置,装反通电可能损坏电容。",
    "polarity_note_en": "The side with the stripe mark on the body is the negative terminal. Match the polarity mark in the overlay; a reversed capacitor can be damaged when powered."
  },
  "sot23_5": {
    "temp_c": 330,
    "tip": "尖头",
    "points": [
      "焊接前先确认 1 脚位置与方向,再放置元件",
      "先焊一个引脚固定,检查器件平整、方向正确后再焊其余引脚",
      "每个引脚加热 2~3 秒,避免长时间受热",
      "引脚间距较小,锡量宜少;出现连锡时涂助焊剂,用吸锡带清除",
      "无铅焊锡需适当提高温度"
    ],
    "points_en": [
      "Confirm the pin 1 position and orientation before placing the part",
      "Solder one pin to fix it, check the part is flat and correctly oriented, then solder the other pins",
      "Heat each pin for 2-3 s and avoid prolonged heating",
      "Pins are closely spaced, so use little solder; if pins bridge, apply flux and clear them with solder wick",
      "With lead-free solder, raise the temperature"
    ]
  },
  "ic_soic": {
    "temp_c": 340,
    "tip": "刀头",
    "points": [
      "焊接前先确认 1 脚位置与方向,对准焊盘后再放置元件",
      "先焊对角的一个引脚固定,确认所有引脚对位无偏移后再焊对角的另一个引脚",
      "涂少量助焊剂,用刀头沿引脚方向逐排拖焊,速度均匀、锡量宜少",
      "出现连锡时涂助焊剂,用烙铁头或吸锡带吸除多余焊锡",
      "焊接后检查每个引脚是否润湿良好,没有连锡或虚焊"
    ],
    "points_en": [
      "Confirm the pin 1 position and orientation, and align the part to the pads before soldering",
      "Solder one corner pin to fix it, confirm all pins are aligned with no offset, then solder the opposite corner pin",
      "Apply a little flux and drag-solder row by row along the pins with the chisel tip, at an even speed and with little solder",
      "If pins bridge, apply flux and remove the excess with the tip or solder wick",
      "After soldering, check that every pin is well wetted with no bridges or cold joints"
    ],
    "polarity_note": "请对照 Overlay 上的 1 脚标记确认方向后再焊接。",
    "polarity_note_en": "Check the pin 1 mark in the overlay to confirm the orientation before soldering."
  },
  "ic_qfn": {
    "temp_c": 340,
    "tip": "刀头",
    "points": [
      "QFN/DFN/LGA 的引脚在封装底部或边缘内侧,烙铁往往无法直接加热;底部有散热焊盘时,建议使用热风枪",
      "热风焊接前先给焊盘涂助焊剂并预上锡,放置元件时对准 1 脚与焊盘",
      "热风温度从较低开始,保持风嘴移动,不要对一处长时间吹热;必要时对电路板底部预热",
      "焊锡熔化后元件会因表面张力自动对位,此时不要按压或拨动元件",
      "周围的塑料件和怕热元件需遮挡或避开;焊后待其自然冷却,再检查是否连锡"
    ],
    "points_en": [
      "QFN/DFN/LGA leads sit under the package or just inside its edge, so an iron often cannot heat them directly; if there is a bottom thermal pad, use hot air",
      "Before hot-air soldering, apply flux to the pads and pre-tin them, then place the part aligned to pin 1 and the pads",
      "Start with a lower air temperature and keep the nozzle moving; do not heat one spot for long, and preheat the underside of the board if needed",
      "Once the solder melts, surface tension pulls the part into alignment; do not press or nudge the part at that point",
      "Shield or avoid nearby plastic parts and heat-sensitive components; let the board cool naturally, then check for bridges"
    ],
    "polarity_note": "请对照 Overlay 上的 1 脚标记确认方向后再焊接;底部焊盘焊后无法目视检查,放置前务必对准。",
    "polarity_note_en": "Check the pin 1 mark in the overlay to confirm the orientation before soldering. The bottom pads cannot be inspected afterward, so align the part carefully before heating."
  },
  "through_hole": {
    "temp_c": 350,
    "tip": "马蹄头",
    "points": [
      "先把元件引脚插入过孔并确认方向、高度,必要时先固定元件使其贴紧板面",
      "烙铁头同时接触焊盘与引脚,加热约 2 秒后再从另一侧接触加入焊锡,让焊锡自然流入过孔",
      "焊点应呈光亮的圆锥形并填满过孔;锡量过少或表面灰暗需补焊",
      "接地或大面积铜箔的焊盘吸热快,可适当延长加热时间,但不要超过约 5 秒",
      "焊接后用斜口钳剪去多余引脚时请佩戴护目镜,避免飞溅;待焊点自然冷却再触碰"
    ],
    "points_en": [
      "Insert the leads through the holes first and confirm the orientation and height; hold the part against the board if needed",
      "Touch the tip to the pad and lead together, heat for about 2 s, then feed solder from the opposite side so it flows into the hole",
      "A good joint is a shiny cone that fills the hole; too little solder or a dull surface needs reworking",
      "Pads connected to ground or large copper areas absorb heat quickly; heat a little longer, but do not exceed about 5 s",
      "Wear eye protection when trimming excess leads with flush cutters to avoid flying clippings; let the joint cool naturally before touching it"
    ]
  }
};

export default tipsData;
