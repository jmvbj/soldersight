// ??????esp-50???? 50x50 mm ??? demo-small???? 40x30 mm ??????
// demo-small ? tools/fixtures/demo_small.kicad_pcb ? tools/parse_pcb.py?--side B.Cu??????????????????????
import { Board } from '../logic/types';
import { boardData } from './board_data';

export interface SampleBoard {
  id: string;
  name: string;
  board: Board;
}

export const demoSmallBoard: Board = {
    "schema_version": 2,
    "board_id": "288300cb",
    "component_count": 8,
    "side": "B.Cu",
    "board": {
      "width_mm": 40.0,
      "height_mm": 30.0,
      "x_min": 100.0,
      "x_max": 140.0,
      "y_min": 100.0,
      "y_max": 130.0
    },
    "components": [
      {
        "ref": "R1",
        "value": "10k",
        "footprint": "Resistor_SMD:R_0603_1608Metric",
        "type": "res_0603",
        "group": 1,
        "center": {
          "u": 0.8,
          "v": 0.2667
        },
        "rotation": 180.0,
        "pads": [
          {
            "id": "1",
            "u": 0.8206,
            "v": 0.2667,
            "w_mm": 0.8,
            "h_mm": 0.95
          },
          {
            "id": "2",
            "u": 0.7794,
            "v": 0.2667,
            "w_mm": 0.8,
            "h_mm": 0.95
          }
        ]
      },
      {
        "ref": "R2",
        "value": "4.7k",
        "footprint": "Resistor_SMD:R_0603_1608Metric",
        "type": "res_0603",
        "group": 1,
        "center": {
          "u": 0.8,
          "v": 0.4667
        },
        "rotation": 90.0,
        "pads": [
          {
            "id": "1",
            "u": 0.8,
            "v": 0.4942,
            "w_mm": 0.95,
            "h_mm": 0.8
          },
          {
            "id": "2",
            "u": 0.8,
            "v": 0.4392,
            "w_mm": 0.95,
            "h_mm": 0.8
          }
        ]
      },
      {
        "ref": "C1",
        "value": "100nF",
        "footprint": "Capacitor_SMD:C_0603_1608Metric",
        "type": "cap",
        "group": 2,
        "center": {
          "u": 0.6,
          "v": 0.2667
        },
        "rotation": 180.0,
        "pads": [
          {
            "id": "1",
            "u": 0.6206,
            "v": 0.2667,
            "w_mm": 0.8,
            "h_mm": 0.95
          },
          {
            "id": "2",
            "u": 0.5794,
            "v": 0.2667,
            "w_mm": 0.8,
            "h_mm": 0.95
          }
        ]
      },
      {
        "ref": "C2",
        "value": "10uF",
        "footprint": "Capacitor_SMD:C_0603_1608Metric",
        "type": "cap",
        "group": 2,
        "center": {
          "u": 0.6,
          "v": 0.4667
        },
        "rotation": 90.0,
        "pads": [
          {
            "id": "1",
            "u": 0.6,
            "v": 0.4942,
            "w_mm": 0.95,
            "h_mm": 0.8
          },
          {
            "id": "2",
            "u": 0.6,
            "v": 0.4392,
            "w_mm": 0.95,
            "h_mm": 0.8
          }
        ]
      },
      {
        "ref": "U1",
        "value": "LM358",
        "footprint": "Package_SO:SOIC-8_3.9x4.9mm_P1.27mm",
        "type": "ic_soic",
        "group": 4,
        "center": {
          "u": 0.3,
          "v": 0.5
        },
        "rotation": 180.0,
        "pads": [
          {
            "id": "1",
            "u": 0.3675,
            "v": 0.4365,
            "w_mm": 1.5,
            "h_mm": 0.6
          },
          {
            "id": "8",
            "u": 0.2325,
            "v": 0.4365,
            "w_mm": 1.5,
            "h_mm": 0.6
          },
          {
            "id": "2",
            "u": 0.3675,
            "v": 0.4788,
            "w_mm": 1.5,
            "h_mm": 0.6
          },
          {
            "id": "7",
            "u": 0.2325,
            "v": 0.4788,
            "w_mm": 1.5,
            "h_mm": 0.6
          },
          {
            "id": "3",
            "u": 0.3675,
            "v": 0.5212,
            "w_mm": 1.5,
            "h_mm": 0.6
          },
          {
            "id": "6",
            "u": 0.2325,
            "v": 0.5212,
            "w_mm": 1.5,
            "h_mm": 0.6
          },
          {
            "id": "4",
            "u": 0.3675,
            "v": 0.5635,
            "w_mm": 1.5,
            "h_mm": 0.6
          },
          {
            "id": "5",
            "u": 0.2325,
            "v": 0.5635,
            "w_mm": 1.5,
            "h_mm": 0.6
          }
        ]
      },
      {
        "ref": "Q1",
        "value": "MMBT3904",
        "footprint": "Package_TO_SOT_SMD:SOT-23",
        "type": "transistor",
        "group": 5,
        "center": {
          "u": 0.8,
          "v": 0.7667
        },
        "rotation": 180.0,
        "pads": [
          {
            "id": "1",
            "u": 0.8238,
            "v": 0.8,
            "w_mm": 0.8,
            "h_mm": 0.9
          },
          {
            "id": "2",
            "u": 0.7762,
            "v": 0.8,
            "w_mm": 0.8,
            "h_mm": 0.9
          },
          {
            "id": "3",
            "u": 0.8,
            "v": 0.7333,
            "w_mm": 0.8,
            "h_mm": 0.9
          }
        ],
        "polarity": {
          "pin1": {
            "u": 0.8238,
            "v": 0.8
          },
          "direction": "pin1 位于 (0.824, 0.800)，指向元件中心 (0.800, 0.767)"
        }
      },
      {
        "ref": "TP1",
        "value": "TP",
        "footprint": "TestPoint:TestPoint_Pad_D1.0mm",
        "type": "testpoint",
        "group": 7,
        "center": {
          "u": 0.175,
          "v": 0.2
        },
        "rotation": 180.0,
        "pads": [
          {
            "id": "1",
            "u": 0.175,
            "v": 0.2,
            "w_mm": 1.0,
            "h_mm": 1.0
          }
        ]
      },
      {
        "ref": "TP2",
        "value": "TP",
        "footprint": "TestPoint:TestPoint_Pad_D1.0mm",
        "type": "testpoint",
        "group": 7,
        "center": {
          "u": 0.175,
          "v": 0.8
        },
        "rotation": 180.0,
        "pads": [
          {
            "id": "1",
            "u": 0.175,
            "v": 0.8,
            "w_mm": 1.0,
            "h_mm": 1.0
          }
        ]
      }
    ]
  };

export const SAMPLE_BOARDS: SampleBoard[] = [
  { id: 'esp-50', name: 'ESP 50x50', board: boardData },
  { id: 'demo-small', name: 'Demo small 40x30', board: demoSmallBoard },
];

export default SAMPLE_BOARDS;
