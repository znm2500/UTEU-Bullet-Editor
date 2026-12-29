import { shapes } from './board.js';
/* 内置骨头预设 */
const boneDefinitions = {
  "arrow": {
    "id": "arrow",
    "name": "箭头骨",
    "category": "bones",
    "gml": {
      "function": "Battle_MakeBoneArrow",
      "arguments": [
        "x",
        "y",
        "length",
        "hspeed",
        "vspeed",
        "type",
        "out",
        "angle",
        "rotate",
        "auto_destroy",
        "duration",
        "scale",
        "extra_angle",
        "follow",
        "follow_board",
        "follow_angle",
        "point",
        "point_at",
        "follow_x",
        "follow_y"
      ],
      "requiredCount": 10,
      "editorExportCount": 20
    },
    "placement": {
      "x": "pointer.x",
      "y": "pointer.y",
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px"
      },
      "length": {
        "label": "长度",
        "type": "number",
        "unit": "px",
        "default": 60,
        "minimum": 0
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "angle": {
        "label": "角度",
        "type": "number",
        "unit": "deg",
        "default": 90
      },
      "rotate": {
        "label": "自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0
      },
      "auto_destroy": {
        "label": "离开房间后销毁",
        "type": "boolean",
        "default": false
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "default": 340,
        "gmlDefault": -1,
        "unlimitedValue": -1
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      },
      "scale": {
        "label": "侧骨长度比例",
        "type": "number",
        "default": 0.5,
        "minimum": 0,
        "gmlDefault": 0.5
      },
      "extraAngle": {
        "label": "侧骨夹角",
        "type": "number",
        "unit": "deg",
        "default": 30,
        "gmlDefault": 30,
        "gmlArgument": "extra_angle",
        "gmlInstanceProperty": "extra_angle"
      }
    },
    "tweenable": [
      "x",
      "y",
      "angle",
      "length",
      "hspeed",
      "vspeed",
      "rotate",
      "scale",
      "extraAngle"
    ]
  },
  "bottom": {
    "id": "bottom",
    "name": "下边骨头",
    "category": "bones",
    "gml": {
      "function": "Battle_MakeBoneBottom",
      "arguments": [
        "x",
        "length",
        "hspeed",
        "type",
        "out",
        "rotate",
        "auto_destroy",
        "duration",
        "follow",
        "follow_board",
        "follow_target",
        "follow_angle",
        "point",
        "point_at",
        "follow_x",
        "follow_y"
      ],
      "requiredCount": 7,
      "editorExportCount": 16
    },
    "placement": {
      "x": "pointer.x",
      "y": {
        "source": "boardEdge",
        "side": "down",
        "inwardSign": -1,
        "inset": 5,
        "addHalfLength": true
      },
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px",
        "editable": false,
        "derivedFrom": "boardEdge"
      },
      "length": {
        "label": "长度",
        "type": "number",
        "unit": "px",
        "default": 60,
        "minimum": 0
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0,
        "editable": false
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "angle": {
        "label": "角度",
        "type": "number",
        "unit": "deg",
        "default": 90,
        "editable": false
      },
      "rotate": {
        "label": "自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0
      },
      "auto_destroy": {
        "label": "离开房间后销毁",
        "type": "boolean",
        "default": false
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "default": 340,
        "gmlDefault": -1,
        "unlimitedValue": -1
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      }
    },
    "tweenable": [
      "x",
      "y",
      "angle",
      "length",
      "hspeed",
      "vspeed",
      "rotate"
    ]
  },
  "circle": {
    "id": "circle",
    "name": "环形骨头",
    "category": "bones",
    "gml": {
      "function": "Makebonecircle",
      "arguments": [
        "number",
        "angle",
        "type",
        "x",
        "y",
        "size_x",
        "size_y",
        "length",
        "out",
        "roting",
        "rot",
        "extra_angle",
        "rotate",
        "duration",
        "rott"
      ],
      "requiredCount": 9,
      "editorExportCount": 13,
      "editorNote": "引擎构造函数的末两个参数误读 duration。改为创建后写入 duration 与 rott。"
    },
    "placement": {
      "x": "pointer.x",
      "y": "pointer.y",
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px"
      },
      "length": {
        "label": "长度",
        "type": "number",
        "unit": "px",
        "default": 60,
        "minimum": 0
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0,
        "gmlInstanceProperty": "hspeed"
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0,
        "gmlInstanceProperty": "vspeed"
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "angle": {
        "label": "角度",
        "type": "number",
        "unit": "deg",
        "default": 0
      },
      "rotate": {
        "label": "环形自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0,
        "gmlArgument": "rot",
        "gmlInstanceProperty": "rot"
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      },
      "count": {
        "label": "数量",
        "type": "integer",
        "default": 10,
        "minimum": 1,
        "maximum": 128,
        "gmlArgument": "number"
      },
      "radiusX": {
        "label": "水平半径",
        "type": "number",
        "unit": "px",
        "default": 65,
        "minimum": 0,
        "gmlArgument": "size_x",
        "gmlInstanceProperty": "size_x"
      },
      "radiusY": {
        "label": "垂直半径",
        "type": "number",
        "unit": "px",
        "default": 65,
        "minimum": 0,
        "gmlArgument": "size_y",
        "gmlInstanceProperty": "size_y"
      },
      "phase": {
        "label": "旋转相位",
        "type": "number",
        "unit": "deg",
        "default": 0,
        "gmlInstanceProperty": "rott"
      },
      "extraAngle": {
        "label": "骨头偏角",
        "type": "number",
        "unit": "deg",
        "default": 0,
        "gmlArgument": "extra_angle",
        "gmlInstanceProperty": "extra_angle"
      }
    },
    "tweenable": [
      "x",
      "y",
      "angle",
      "length",
      "hspeed",
      "vspeed",
      "rotate",
      "radiusX",
      "radiusY",
      "phase",
      "extraAngle"
    ]
  },
  "left": {
    "id": "left",
    "name": "左边骨头",
    "category": "bones",
    "gml": {
      "function": "Battle_MakeBoneLeft",
      "arguments": [
        "y",
        "length",
        "vspeed",
        "type",
        "out",
        "rotate",
        "auto_destroy",
        "duration",
        "follow",
        "follow_board",
        "follow_target",
        "follow_angle",
        "point",
        "point_at",
        "follow_x",
        "follow_y"
      ],
      "requiredCount": 7,
      "editorExportCount": 16
    },
    "placement": {
      "x": {
        "source": "boardEdge",
        "side": "left",
        "inwardSign": 1,
        "inset": 5,
        "addHalfLength": true
      },
      "y": "pointer.y",
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px",
        "editable": false,
        "derivedFrom": "boardEdge"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px"
      },
      "length": {
        "label": "长度",
        "type": "number",
        "unit": "px",
        "default": 60,
        "minimum": 0
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0,
        "editable": false
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "angle": {
        "label": "角度",
        "type": "number",
        "unit": "deg",
        "default": 0,
        "editable": false
      },
      "rotate": {
        "label": "自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0
      },
      "auto_destroy": {
        "label": "离开房间后销毁",
        "type": "boolean",
        "default": false
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "default": 340,
        "gmlDefault": -1,
        "unlimitedValue": -1
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      }
    },
    "tweenable": [
      "x",
      "y",
      "angle",
      "length",
      "hspeed",
      "vspeed",
      "rotate"
    ]
  },
  "normal": {
    "id": "normal",
    "name": "普通骨头",
    "category": "bones",
    "gml": {
      "function": "Battle_MakeBone",
      "arguments": [
        "x",
        "y",
        "length",
        "hspeed",
        "vspeed",
        "type",
        "out",
        "angle",
        "rotate",
        "auto_destroy",
        "duration",
        "follow",
        "follow_board",
        "follow_target",
        "follow_angle",
        "point",
        "point_at",
        "follow_x",
        "follow_y"
      ],
      "requiredCount": 10,
      "editorExportCount": 19
    },
    "placement": {
      "x": "pointer.x",
      "y": "pointer.y",
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px"
      },
      "length": {
        "label": "长度",
        "type": "number",
        "unit": "px",
        "default": 60,
        "minimum": 0
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "angle": {
        "label": "角度",
        "type": "number",
        "unit": "deg",
        "default": 90
      },
      "rotate": {
        "label": "自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0
      },
      "auto_destroy": {
        "label": "离开房间后销毁",
        "type": "boolean",
        "default": false
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "default": 340,
        "gmlDefault": -1,
        "unlimitedValue": -1
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      }
    },
    "tweenable": [
      "x",
      "y",
      "angle",
      "length",
      "hspeed",
      "vspeed",
      "rotate"
    ]
  },
  "pairH": {
    "id": "pairH",
    "name": "左右骨头组",
    "category": "bones",
    "gml": {
      "function": "Battle_MakeBoneTwoH",
      "arguments": [
        "x",
        "y",
        "vspeed",
        "type",
        "out",
        "rotate",
        "gap",
        "auto_destroy",
        "duration",
        "follow",
        "follow_board",
        "follow_target",
        "follow_angle",
        "point",
        "point_at",
        "follow_x",
        "follow_y"
      ],
      "requiredCount": 8,
      "editorExportCount": 17,
      "returnType": "instance[2]",
      "tweenConditions": {
        "gapPosition": {
          "gapLocked": true
        },
        "firstLength": {
          "gapLocked": false
        },
        "secondLength": {
          "gapLocked": false
        }
      }
    },
    "placement": {
      "x": "pointer.x",
      "y": "pointer.y",
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px"
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0,
        "gmlInstanceProperty": "hspeed"
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "angle": {
        "label": "骨头组相对角度",
        "type": "number",
        "unit": "deg",
        "default": 0,
        "editable": false
      },
      "rotate": {
        "label": "自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0
      },
      "auto_destroy": {
        "label": "离开房间后销毁",
        "type": "boolean",
        "default": false
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "default": 340,
        "gmlDefault": -1,
        "unlimitedValue": -1
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      },
      "gap": {
        "label": "单侧间隙",
        "type": "number",
        "unit": "px",
        "default": 20,
        "editableWhen": {
          "gapLocked": true
        }
      },
      "gapLocked": {
        "label": "间隙锁定",
        "type": "boolean",
        "default": true
      },
      "gapPosition": {
        "label": "间隙位置偏移",
        "type": "number",
        "unit": "px",
        "default": 0,
        "axis": "x",
        "editable": false
      },
      "firstLength": {
        "label": "左侧长度",
        "type": "number",
        "unit": "px",
        "minimum": 0,
        "derivedFrom": "boardAndGap",
        "editableWhen": {
          "gapLocked": false
        }
      },
      "secondLength": {
        "label": "右侧长度",
        "type": "number",
        "unit": "px",
        "minimum": 0,
        "derivedFrom": "boardAndGap",
        "editableWhen": {
          "gapLocked": false
        }
      }
    },
    "tweenable": [
      "x",
      "y",
      "angle",
      "hspeed",
      "vspeed",
      "rotate",
      "gapPosition",
      "firstLength",
      "secondLength"
    ]
  },
  "pairV": {
    "id": "pairV",
    "name": "上下骨头组",
    "category": "bones",
    "gml": {
      "function": "Battle_MakeBoneTwoV",
      "arguments": [
        "x",
        "y",
        "hspeed",
        "type",
        "out",
        "rotate",
        "gap",
        "auto_destroy",
        "duration",
        "follow",
        "follow_board",
        "follow_target",
        "follow_angle",
        "point",
        "point_at",
        "follow_x",
        "follow_y"
      ],
      "requiredCount": 8,
      "editorExportCount": 17,
      "returnType": "instance[2]",
      "tweenConditions": {
        "gapPosition": {
          "gapLocked": true
        },
        "firstLength": {
          "gapLocked": false
        },
        "secondLength": {
          "gapLocked": false
        }
      }
    },
    "placement": {
      "x": "pointer.x",
      "y": "pointer.y",
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px"
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0,
        "gmlInstanceProperty": "vspeed"
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "angle": {
        "label": "骨头组相对角度",
        "type": "number",
        "unit": "deg",
        "default": 0,
        "editable": false
      },
      "rotate": {
        "label": "自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0
      },
      "auto_destroy": {
        "label": "离开房间后销毁",
        "type": "boolean",
        "default": false
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "default": 340,
        "gmlDefault": -1,
        "unlimitedValue": -1
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      },
      "gap": {
        "label": "单侧间隙",
        "type": "number",
        "unit": "px",
        "default": 20,
        "editableWhen": {
          "gapLocked": true
        }
      },
      "gapLocked": {
        "label": "间隙锁定",
        "type": "boolean",
        "default": true
      },
      "gapPosition": {
        "label": "间隙位置偏移",
        "type": "number",
        "unit": "px",
        "default": 0,
        "axis": "y",
        "editable": false
      },
      "firstLength": {
        "label": "上侧长度",
        "type": "number",
        "unit": "px",
        "minimum": 0,
        "derivedFrom": "boardAndGap",
        "editableWhen": {
          "gapLocked": false
        }
      },
      "secondLength": {
        "label": "下侧长度",
        "type": "number",
        "unit": "px",
        "minimum": 0,
        "derivedFrom": "boardAndGap",
        "editableWhen": {
          "gapLocked": false
        }
      }
    },
    "tweenable": [
      "x",
      "y",
      "angle",
      "hspeed",
      "vspeed",
      "rotate",
      "gapPosition",
      "firstLength",
      "secondLength"
    ]
  },
  "right": {
    "id": "right",
    "name": "右边骨头",
    "category": "bones",
    "gml": {
      "function": "Battle_MakeBoneRight",
      "arguments": [
        "y",
        "length",
        "vspeed",
        "type",
        "out",
        "rotate",
        "auto_destroy",
        "duration",
        "follow",
        "follow_board",
        "follow_target",
        "follow_angle",
        "point",
        "point_at",
        "follow_x",
        "follow_y"
      ],
      "requiredCount": 7,
      "editorExportCount": 16
    },
    "placement": {
      "x": {
        "source": "boardEdge",
        "side": "right",
        "inwardSign": -1,
        "inset": 5,
        "addHalfLength": true
      },
      "y": "pointer.y",
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px",
        "editable": false,
        "derivedFrom": "boardEdge"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px"
      },
      "length": {
        "label": "长度",
        "type": "number",
        "unit": "px",
        "default": 60,
        "minimum": 0
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0,
        "editable": false
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "angle": {
        "label": "角度",
        "type": "number",
        "unit": "deg",
        "default": 180,
        "editable": false
      },
      "rotate": {
        "label": "自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0
      },
      "auto_destroy": {
        "label": "离开房间后销毁",
        "type": "boolean",
        "default": false
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "default": 340,
        "gmlDefault": -1,
        "unlimitedValue": -1
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      }
    },
    "tweenable": [
      "x",
      "y",
      "angle",
      "length",
      "hspeed",
      "vspeed",
      "rotate"
    ]
  },
  "solid": {
    "id": "solid",
    "name": "三维骨头",
    "category": "bones",
    "gml": {
      "function": "Battle_MakeBone3D",
      "arguments": [
        "x",
        "y",
        "angle_x",
        "angle_y",
        "angle_z",
        "rotate_x",
        "rotate_y",
        "rotate_z",
        "scale_x",
        "scale_y",
        "scale_z",
        "vspeed",
        "hspeed",
        "shape",
        "type",
        "out",
        "duration",
        "gap"
      ],
      "requiredCount": 16,
      "editorExportCount": 18
    },
    "placement": {
      "x": "pointer.x",
      "y": "pointer.y",
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px"
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "default": 340,
        "gmlDefault": -1,
        "unlimitedValue": -1
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      },
      "angleX": {
        "label": "X 角度",
        "type": "number",
        "unit": "deg",
        "default": 0,
        "gmlArgument": "angle_x",
        "gmlInstanceProperty": "anglex"
      },
      "rotateX": {
        "label": "X 自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0,
        "gmlArgument": "rotate_x",
        "gmlInstanceProperty": "angxs"
      },
      "scaleX": {
        "label": "X 缩放",
        "type": "number",
        "default": 30,
        "gmlArgument": "scale_x",
        "gmlInstanceProperty": "scalex"
      },
      "angleY": {
        "label": "Y 角度",
        "type": "number",
        "unit": "deg",
        "default": 0,
        "gmlArgument": "angle_y",
        "gmlInstanceProperty": "angley"
      },
      "rotateY": {
        "label": "Y 自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0,
        "gmlArgument": "rotate_y",
        "gmlInstanceProperty": "angys"
      },
      "scaleY": {
        "label": "Y 缩放",
        "type": "number",
        "default": 30,
        "gmlArgument": "scale_y",
        "gmlInstanceProperty": "scaley"
      },
      "angleZ": {
        "label": "Z 角度",
        "type": "number",
        "unit": "deg",
        "default": 0,
        "gmlArgument": "angle_z",
        "gmlInstanceProperty": "anglez"
      },
      "rotateZ": {
        "label": "Z 自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0,
        "gmlArgument": "rotate_z",
        "gmlInstanceProperty": "angzs"
      },
      "scaleZ": {
        "label": "Z 缩放",
        "type": "number",
        "default": 30,
        "gmlArgument": "scale_z",
        "gmlInstanceProperty": "scalez"
      },
      "shape": {
        "label": "形状",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "立方体",
          "1": "正四面体",
          "2": "正八面体",
          "3": "正十二面体",
          "4": "正二十面体"
        }
      },
      "gap": {
        "label": "边长间隔",
        "type": "number",
        "unit": "px",
        "default": 40,
        "minimum": 1,
        "gmlDefault": 40
      }
    },
    "tweenable": [
      "x",
      "y",
      "hspeed",
      "vspeed",
      "angleX",
      "rotateX",
      "scaleX",
      "angleY",
      "rotateY",
      "scaleY",
      "angleZ",
      "rotateZ",
      "scaleZ",
      "gap"
    ]
  },
  "top": {
    "id": "top",
    "name": "上边骨头",
    "category": "bones",
    "gml": {
      "function": "Battle_MakeBoneTop",
      "arguments": [
        "x",
        "length",
        "hspeed",
        "type",
        "out",
        "rotate",
        "auto_destroy",
        "duration",
        "follow",
        "follow_board",
        "follow_target",
        "follow_angle",
        "point",
        "point_at",
        "follow_x",
        "follow_y"
      ],
      "requiredCount": 7,
      "editorExportCount": 16
    },
    "placement": {
      "x": "pointer.x",
      "y": {
        "source": "boardEdge",
        "side": "up",
        "inwardSign": 1,
        "inset": 5,
        "addHalfLength": true
      },
      "time": "playhead.frame"
    },
    "parameters": {
      "x": {
        "label": "X",
        "type": "number",
        "unit": "px"
      },
      "y": {
        "label": "Y",
        "type": "number",
        "unit": "px",
        "editable": false,
        "derivedFrom": "boardEdge"
      },
      "length": {
        "label": "长度",
        "type": "number",
        "unit": "px",
        "default": 60,
        "minimum": 0
      },
      "hspeed": {
        "label": "水平速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0
      },
      "vspeed": {
        "label": "垂直速度",
        "type": "number",
        "unit": "px/frame",
        "default": 0,
        "editable": false
      },
      "type": {
        "label": "伤害类型",
        "type": "integer",
        "default": 0,
        "options": {
          "0": "白（伤害）",
          "1": "蓝（移动时伤害）",
          "2": "橙（静止时伤害）",
          "3": "绿（回血）",
          "4": "黄（可击碎）"
        }
      },
      "out": {
        "label": "绘制在战斗框外",
        "type": "boolean",
        "default": false,
        "gmlEncoding": "0/1"
      },
      "angle": {
        "label": "角度",
        "type": "number",
        "unit": "deg",
        "default": 270,
        "editable": false
      },
      "rotate": {
        "label": "自旋",
        "type": "number",
        "unit": "deg/frame",
        "default": 0
      },
      "auto_destroy": {
        "label": "离开房间后销毁",
        "type": "boolean",
        "default": false
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "default": 340,
        "gmlDefault": -1,
        "unlimitedValue": -1
      },
      "time": {
        "label": "生成帧",
        "type": "integer",
        "unit": "frame",
        "minimum": 0
      }
    },
    "tweenable": [
      "x",
      "y",
      "angle",
      "length",
      "hspeed",
      "vspeed",
      "rotate"
    ]
  }
};

function editorObject(name, keys, fields = {}, tweenable = []) {
  const parameters = Object.fromEntries(['time', ...keys].map((key) => [key, boneDefinitions.normal.parameters[key]]));
  return { name, parameters: { ...parameters, ...fields }, placement: { x: 'pointer.x', y: 'pointer.y' },
    tweenable, gml: { arguments: [] } };
}

const numberField = (label, value, minimum) => ({ label, type: 'number', default: value, minimum });
const integerField = (label, value, minimum, options) => ({ label, type: 'integer', default: value, minimum, options });
const switchOptions = { 0: '关', 1: '开' };
const poseKeys = ['x', 'y', 'angle', 'hspeed', 'vspeed'];
const soulKinds = ['soulRed', 'soulBlue', 'soulGreen', 'soulPurple', 'soulYellow', 'soulAqua', 'soulOrange'];
const soulDefinition = (name, fields = {}) => editorObject(name, ['x', 'y'], {
  resetPosition: integerField('切换时定位', 0, 0, { 0: '沿用当前位置', 1: '使用设置坐标' }),
  followBoard: integerField('跟随战斗框位移', 0, 0, switchOptions),
  ...fields
}, ['x', 'y']);
const gravityFields = {
  gravityDir: integerField('重力方向', 270, 0, { 0: '右', 90: '上', 180: '左', 270: '下' }),
  jumpSpeed: numberField('跳跃初速度', 4.8, 0), jumpGravity: numberField('上升重力', 0.15, 0),
  fallGravity: numberField('下落重力', 0.15, 0), maxFall: numberField('最大落速', 20, 0)
};
Object.assign(boneDefinitions, {
  soulRed: soulDefinition('红色灵魂'),
  soulBlue: soulDefinition('蓝色灵魂', {
    ...gravityFields, impactSpeed: numberField('重力冲击速度', 0, 0)
  }),
  soulGreen: soulDefinition('绿色灵魂', {
    shieldMode: integerField('护盾转向', 1, 0, { 0: '点按切换', 1: '按住旋转' }),
    shieldAngle: integerField('护盾初始方向', 90, -90, { 90: '上', 180: '左', 0: '右', '-90': '下' })
  }),
  soulPurple: soulDefinition('紫色灵魂', {
    railMode: integerField('轨道方向', 0, 0, { 0: '横向', 1: '纵向', 2: '网格' }),
    railPairs: { ...integerField('每侧轨道数', 1, 0), maximum: 16 },
    railGap: numberField('轨道间距', 32, 11)
  }),
  soulYellow: soulDefinition('黄色灵魂', {
    aimMode: integerField('射击方式', 0, 0, { 0: '向上射击', 1: '鼠标瞄准' })
  }),
  soulAqua: soulDefinition('青色灵魂', {
    aquaMode: integerField('移动方式', 1, 0, { 0: '靠近弹幕移动', 1: '松键传送' })
  }),
  soulOrange: soulDefinition('橙色灵魂', { orangeDir: numberField('初始方向（°）', 0) }),
  soulGravity: editorObject('重力控制', [], {
    ...gravityFields, impactSpeed: numberField('冲击速度', 10)
  }),
  boneWall: editorObject('骨头墙', ['length', 'duration', 'type'], {
    length: integerField('长度', 30, 1), duration: integerField('停留帧数', 40, -1),
    side: integerField('边缘', 0, 0, { 0: '下', 1: '左', 2: '右', 3: '上' }),
    pause: integerField('预警帧数', 30, 0), followBoard: integerField('跟随战斗框', 0, 0, switchOptions)
  }),
  blaster: editorObject('龙骨炮', ['x', 'y', 'angle', 'type', 'duration'], {
    angle: numberField('起始角度', 0), duration: integerField('光束维持帧数', 35, 0),
    targetX: numberField('目标 X 偏移', 0), targetY: numberField('目标 Y 偏移', 0),
    targetAngle: numberField('目标角度', 0), scaleX: numberField('横向倍率', 2, 0.1),
    scaleY: numberField('纵向倍率', 2, 0.1), pause: integerField('移动完成后的等待帧数', 25, 0),
    moveTime: integerField('移动帧数', 25, 0), releaseStay: integerField('开火后停留帧数', 0, 0)
  }),
  platform: editorObject('跳板', ['x', 'y', 'angle', 'length', 'hspeed', 'vspeed', 'duration', 'auto_destroy'], {
    length: { ...numberField('宽度', 48, 1), gmlInstanceProperty: 'width' },
    angle: numberField('角度', 0), duration: integerField('持续帧数', 120, -1),
    sticky: integerField('带动灵魂', 1, 0, switchOptions), bounce: integerField('碰边反弹', 0, 0, switchOptions),
    auto_destroy: { label: '离开房间后销毁', type: 'boolean', default: true }
  }, ['x', 'y', 'angle', 'length', 'hspeed', 'vspeed']),
  texture: editorObject('外部贴图', [...poseKeys, 'duration'], {
    angle: { ...numberField('角度', 0), gmlInstanceProperty: 'image_angle' },
    duration: integerField('持续帧数', 60, -1),
    scale: numberField('倍率', 1, 0.01)
  }, [...poseKeys, 'scale']),
  camera: editorObject('摄像机', ['x', 'y', 'angle'], {
    x: numberField('视口左上 X', 0), y: numberField('视口左上 Y', 0), angle: numberField('角度', 0),
    scale: numberField('缩放', 1, 0.01)
  }, ['x', 'y', 'angle', 'scale']),
  audio: editorObject('外部音频', ['duration'], { duration: integerField('播放帧数（-1 为完整播放）', -1, -1) }),
  parent: editorObject('空父物体', ['x', 'y', 'angle', 'duration', 'hspeed', 'vspeed', 'rotate'], {
    duration: integerField('持续时间（-1 为不限）', -1, -1)
  }, ['x', 'y', 'angle', 'hspeed', 'vspeed', 'rotate']),
  loop: editorObject('循环排列', ['x', 'y', 'angle'], {}, ['x', 'y', 'angle']),
  presetInstance: editorObject('预设对象', ['x', 'y', 'angle'], {
    angle: numberField('角度', 0),
    mirrorX: integerField('水平镜像', 0, 0, switchOptions),
    mirrorY: integerField('垂直镜像', 0, 0, switchOptions),
    presetId: { ...integerField('预设', 0, 1), editable: false }
  })
});
const specialKinds = new Set([...soulKinds, 'soulGravity', 'boneWall', 'blaster', 'platform', 'texture', 'audio', 'camera', 'parent', 'loop', 'presetInstance']);
const isSoul = (b) => b.kind === 'soulGravity' || soulKinds.includes(b.kind);
const isMediaObject = (b) => b.kind === 'texture' || b.kind === 'audio';
// The base object has no sprite in UTEU. A default sprite gives it a collision mask.
boneDefinitions.bullet = editorObject('通用弹幕', [...poseKeys, 'rotate', 'type', 'out', 'auto_destroy', 'duration'], {
  angle: numberField('角度', 0),
  type: integerField('弹幕颜色', 0, 0, { 0: '白色', 1: '蓝色', 2: '橙色', 3: '绿色', 4: '黄（可击碎）' }),
  scaleX: { ...numberField('横向倍率', 1), gmlInstanceProperty: 'image_xscale' },
  scaleY: { ...numberField('纵向倍率', 1), gmlInstanceProperty: 'image_yscale' },
  spriteFrame: { ...numberField('精灵帧', 0, 0), gmlInstanceProperty: 'image_index' },
  spriteSpeed: { ...numberField('精灵播放速度', 0), gmlInstanceProperty: 'image_speed' }
}, [...poseKeys, 'rotate', 'scaleX', 'scaleY', 'spriteFrame', 'spriteSpeed']);
const individualKinds = ['normal', 'top', 'bottom', 'left', 'right', 'pairH', 'pairV', 'bullet'];
const toggle = (label, value = 0) => integerField(label, value, 0, switchOptions);
for (const kind of [...individualKinds, 'arrow']) {
  const fields = boneDefinitions[kind].parameters;
  // Disposing just one child would invalidate the composite object's Step event.
  if (kind !== 'arrow') fields.disposable = toggle('碰撞后销毁');
  if (kind !== 'bullet') fields.point = toggle('使用单端原点', kind === 'arrow' ? 1 : 0);
  Object.assign(fields, {
    point_at: toggle('朝向移动方向'), angle_offset: numberField('朝向偏角', 180),
    follow: toggle('启用跟随'), follow_board: toggle('跟随战斗框'),
    follow_target: integerField('跟随目标', 0, -1, { 0: '固定中心', '-1': '灵魂' }),
    follow_angle: numberField('跟随角度', 0), follow_x: numberField('跟随中心 X', 0), follow_y: numberField('跟随中心 Y', 0)
  });
}
Object.assign(boneDefinitions.circle.parameters, {
  duration: integerField('持续帧数', -1, -1), roting: toggle('骨头跟随环的朝向', 1),
  ringRotate: { ...numberField('环整体转速', 0), gmlArgument: 'rotate', gmlInstanceProperty: 'rotate' },
  auto_destroy: boneDefinitions.normal.parameters.auto_destroy
});
boneDefinitions.circle.tweenable.push('ringRotate');
boneDefinitions.solid.parameters.auto_destroy = boneDefinitions.normal.parameters.auto_destroy;
boneDefinitions.solid.parameters.gap.minimum = 0;
boneDefinitions.roundWall = editorObject('环形骨墙', ['type', 'rotate'], {
  radius: numberField('安全区半径', 45, 0), pause: integerField('预警帧数', 30, 0),
  duration: integerField('停留帧数', 40, -1)
});
specialKinds.add('roundWall');
boneDefinitions.guardArrow = editorObject('格挡箭矢', ['duration'], {
  type: integerField('箭矢类型', 0, 0, { 0: '直线', 1: '反向' }),
  approach: numberField('来向角度', 0), distance: numberField('起始距离', 500, 0),
  arrowSpeed: numberField('接近速度', 2, 0), range: numberField('销毁距离', 500, 0)
});
specialKinds.add('guardArrow');
boneDefinitions.attack = editorObject('攻击段', [], { duration: integerField('触发区间帧数', 181, 1) });
specialKinds.add('attack');
for (const [kind, name, half, depth] of [['boardAdd', '加框', 45, -1], ['boardCut', '减框', 20, -2]]) {
  boneDefinitions[kind] = editorObject(name, [...poseKeys, 'rotate', 'duration'], {
    boardShape: integerField('战斗框形状', 0, 0, { ...Object.values(shapes) }),
    boardDepth: numberField('框深度', depth),
    radiusX: numberField('横向半径', half, 1), radiusY: numberField('纵向半径', half, 1),
    corner: numberField('圆角半径', 10, 1), sides: { ...integerField('边数', 6, 3), maximum: 32 },
    angle: numberField('角度', 0), rotate: numberField('角速度（°/帧）', 0),
    duration: integerField('持续帧数', -1, -1)
  }, ['x','y','angle','radiusX','radiusY','corner','hspeed','vspeed','rotate']);
  specialKinds.add(kind);
}
for (const [kind, definition] of Object.entries(boneDefinitions)) {
  if (specialKinds.has(kind) || !definition.parameters?.x || !Array.isArray(definition.tweenable)) continue;
  if (!definition.parameters.alpha) {
    definition.parameters.alpha = {
      label: '透明度', type: 'number', default: 1, minimum: 0, maximum: 1,
      gmlInstanceProperty: 'image_alpha'
    };
  }
  if (!definition.tweenable.includes('alpha')) definition.tweenable.push('alpha');
}

export { boneDefinitions, soulKinds, specialKinds, isSoul, isMediaObject, numberField, integerField };
