/* 内置骨头预设 */
const boneDefinitions = {
  "arrow": {
    "id": "arrow",
    "name": "箭头骨头",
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
      "editorExportCount": 13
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
          "4": "黄（伤害）"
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
        "label": "碰撞后销毁",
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
    "optionalGmlParameters": {
      "follow": {
        "label": "启用跟随",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_board": {
        "label": "跟随战斗框",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_angle": {
        "label": "跟随角度",
        "type": "number",
        "unit": "deg",
        "omitValue": "noone"
      },
      "point": {
        "label": "使用单端原点",
        "type": "boolean",
        "gmlDefault": 0
      },
      "point_at": {
        "label": "朝向移动方向",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_x": {
        "label": "跟随中心 X",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
      },
      "follow_y": {
        "label": "跟随中心 Y",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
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
      "editorExportCount": 13,
      "editorNote": "编辑器显式补齐第 13 个实参 point=0，边缘函数会直接读取该位置。"
    },
    "placement": {
      "x": "pointer.x",
      "y": {
        "source": "arenaEdge",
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
        "derivedFrom": "arenaEdge"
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
          "4": "黄（伤害）"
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
        "label": "碰撞后销毁",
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
    "optionalGmlParameters": {
      "follow": {
        "label": "启用跟随",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": false
      },
      "follow_board": {
        "label": "跟随战斗框",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": false
      },
      "follow_target": {
        "label": "跟随目标",
        "type": "instance",
        "gmlDefault": "noone",
        "editorExportValue": "noone"
      },
      "follow_angle": {
        "label": "跟随角度",
        "type": "number",
        "unit": "deg",
        "omitValue": "noone",
        "editorExportValue": "noone"
      },
      "point": {
        "label": "使用单端原点",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": 0
      },
      "point_at": {
        "label": "朝向移动方向",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_x": {
        "label": "跟随中心 X",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
      },
      "follow_y": {
        "label": "跟随中心 Y",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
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
      "editorExportCount": 12,
      "editorNote": "环形自旋传给 rot，旋转相位通过实例 rott 写入。构造函数的可选 duration 和 rott 当前不由编辑器传入。"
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
          "4": "黄（伤害）"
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
    "optionalGmlParameters": {
      "roting": {
        "label": "骨头跟随环的朝向",
        "type": "boolean",
        "gmlDefault": 1,
        "editorExportValue": 1
      },
      "rotate": {
        "label": "构造函数的 rotate 参数",
        "type": "number",
        "unit": "deg/frame",
        "gmlDefault": 0
      },
      "duration": {
        "label": "持续帧数",
        "type": "integer",
        "unit": "frame",
        "gmlDefault": -1
      },
      "rott": {
        "label": "构造函数的 rott 参数",
        "type": "number",
        "unit": "deg",
        "gmlDefault": 0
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
      "editorExportCount": 13,
      "editorNote": "编辑器显式补齐第 13 个实参 point=0，边缘函数会直接读取该位置。"
    },
    "placement": {
      "x": {
        "source": "arenaEdge",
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
        "derivedFrom": "arenaEdge"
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
          "4": "黄（伤害）"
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
        "label": "碰撞后销毁",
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
    "optionalGmlParameters": {
      "follow": {
        "label": "启用跟随",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": false
      },
      "follow_board": {
        "label": "跟随战斗框",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": false
      },
      "follow_target": {
        "label": "跟随目标",
        "type": "instance",
        "gmlDefault": "noone",
        "editorExportValue": "noone"
      },
      "follow_angle": {
        "label": "跟随角度",
        "type": "number",
        "unit": "deg",
        "omitValue": "noone",
        "editorExportValue": "noone"
      },
      "point": {
        "label": "使用单端原点",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": 0
      },
      "point_at": {
        "label": "朝向移动方向",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_x": {
        "label": "跟随中心 X",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
      },
      "follow_y": {
        "label": "跟随中心 Y",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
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
      "editorExportCount": 11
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
          "4": "黄（伤害）"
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
        "label": "碰撞后销毁",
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
    "optionalGmlParameters": {
      "follow": {
        "label": "启用跟随",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_board": {
        "label": "跟随战斗框",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_target": {
        "label": "跟随目标",
        "type": "instance",
        "gmlDefault": "noone"
      },
      "follow_angle": {
        "label": "跟随角度",
        "type": "number",
        "unit": "deg",
        "omitValue": "noone"
      },
      "point": {
        "label": "使用单端原点",
        "type": "boolean",
        "gmlDefault": 0
      },
      "point_at": {
        "label": "朝向移动方向",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_x": {
        "label": "跟随中心 X",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
      },
      "follow_y": {
        "label": "跟随中心 Y",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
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
      "editorExportCount": 9,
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
          "4": "黄（伤害）"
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
        "label": "碰撞后销毁",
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
        "derivedFrom": "arenaAndGap",
        "editableWhen": {
          "gapLocked": false
        }
      },
      "secondLength": {
        "label": "右侧长度",
        "type": "number",
        "unit": "px",
        "minimum": 0,
        "derivedFrom": "arenaAndGap",
        "editableWhen": {
          "gapLocked": false
        }
      }
    },
    "optionalGmlParameters": {
      "follow": {
        "label": "启用跟随",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_board": {
        "label": "跟随战斗框",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_target": {
        "label": "跟随目标",
        "type": "instance",
        "gmlDefault": "noone"
      },
      "follow_angle": {
        "label": "跟随角度",
        "type": "number",
        "unit": "deg",
        "omitValue": "noone"
      },
      "point": {
        "label": "使用单端原点",
        "type": "boolean",
        "gmlDefault": 0
      },
      "point_at": {
        "label": "朝向移动方向",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_x": {
        "label": "跟随中心 X",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
      },
      "follow_y": {
        "label": "跟随中心 Y",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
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
      "editorExportCount": 9,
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
          "4": "黄（伤害）"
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
        "label": "碰撞后销毁",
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
        "derivedFrom": "arenaAndGap",
        "editableWhen": {
          "gapLocked": false
        }
      },
      "secondLength": {
        "label": "下侧长度",
        "type": "number",
        "unit": "px",
        "minimum": 0,
        "derivedFrom": "arenaAndGap",
        "editableWhen": {
          "gapLocked": false
        }
      }
    },
    "optionalGmlParameters": {
      "follow": {
        "label": "启用跟随",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_board": {
        "label": "跟随战斗框",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_target": {
        "label": "跟随目标",
        "type": "instance",
        "gmlDefault": "noone"
      },
      "follow_angle": {
        "label": "跟随角度",
        "type": "number",
        "unit": "deg",
        "omitValue": "noone"
      },
      "point": {
        "label": "使用单端原点",
        "type": "boolean",
        "gmlDefault": 0
      },
      "point_at": {
        "label": "朝向移动方向",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_x": {
        "label": "跟随中心 X",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
      },
      "follow_y": {
        "label": "跟随中心 Y",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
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
      "editorExportCount": 13,
      "editorNote": "编辑器显式补齐第 13 个实参 point=0，边缘函数会直接读取该位置。"
    },
    "placement": {
      "x": {
        "source": "arenaEdge",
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
        "derivedFrom": "arenaEdge"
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
          "4": "黄（伤害）"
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
        "label": "碰撞后销毁",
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
    "optionalGmlParameters": {
      "follow": {
        "label": "启用跟随",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": false
      },
      "follow_board": {
        "label": "跟随战斗框",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": false
      },
      "follow_target": {
        "label": "跟随目标",
        "type": "instance",
        "gmlDefault": "noone",
        "editorExportValue": "noone"
      },
      "follow_angle": {
        "label": "跟随角度",
        "type": "number",
        "unit": "deg",
        "omitValue": "noone",
        "editorExportValue": "noone"
      },
      "point": {
        "label": "使用单端原点",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": 0
      },
      "point_at": {
        "label": "朝向移动方向",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_x": {
        "label": "跟随中心 X",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
      },
      "follow_y": {
        "label": "跟随中心 Y",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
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
    "name": "3D 骨头",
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
          "4": "黄（伤害）"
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
    "optionalGmlParameters": {},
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
      "editorExportCount": 13,
      "editorNote": "编辑器显式补齐第 13 个实参 point=0，边缘函数会直接读取该位置。"
    },
    "placement": {
      "x": "pointer.x",
      "y": {
        "source": "arenaEdge",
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
        "derivedFrom": "arenaEdge"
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
          "4": "黄（伤害）"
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
        "label": "碰撞后销毁",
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
    "optionalGmlParameters": {
      "follow": {
        "label": "启用跟随",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": false
      },
      "follow_board": {
        "label": "跟随战斗框",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": false
      },
      "follow_target": {
        "label": "跟随目标",
        "type": "instance",
        "gmlDefault": "noone",
        "editorExportValue": "noone"
      },
      "follow_angle": {
        "label": "跟随角度",
        "type": "number",
        "unit": "deg",
        "omitValue": "noone",
        "editorExportValue": "noone"
      },
      "point": {
        "label": "使用单端原点",
        "type": "boolean",
        "gmlDefault": 0,
        "editorExportValue": 0
      },
      "point_at": {
        "label": "朝向移动方向",
        "type": "boolean",
        "gmlDefault": 0
      },
      "follow_x": {
        "label": "跟随中心 X",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
      },
      "follow_y": {
        "label": "跟随中心 Y",
        "type": "number",
        "unit": "px",
        "omitValue": "noone"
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
Object.assign(boneDefinitions, {
  soulRed: editorObject('红色灵魂', ['x', 'y'], {
    resetPosition: integerField('切换时定位', 0, 0, { 0: '沿用当前位置', 1: '使用设置坐标' }),
    followBoard: integerField('跟随战斗框位移', 0, 0, switchOptions)
  }, ['x', 'y']),
  soulBlue: editorObject('蓝色灵魂', ['x', 'y'], {
    resetPosition: integerField('切换时定位', 0, 0, { 0: '沿用当前位置', 1: '使用设置坐标' }),
    followBoard: integerField('跟随战斗框位移', 0, 0, switchOptions),
    gravityDir: integerField('重力方向', 270, 0, { 0: '右', 90: '上', 180: '左', 270: '下' }),
    impactSpeed: numberField('重力冲击速度', 0, 0)
  }, ['x', 'y']),
  soulGravity: editorObject('重力控制', [], {
    gravityDir: integerField('重力方向', 270, 0, { 0: '右', 90: '上', 180: '左', 270: '下' }),
    impactSpeed: numberField('冲击速度', 10)
  }),
  boneWall: editorObject('骨头墙', ['length', 'duration', 'type'], {
    length: integerField('长度', 30, 1), duration: integerField('停留帧数', 40, -1),
    side: integerField('边缘', 0, 0, { 0: '下', 1: '左', 2: '右', 3: '上' }),
    pause: integerField('预警帧数', 30, 0), followBoard: integerField('跟随战斗框', 0, 0, switchOptions)
  }),
  blaster: editorObject('Gaster Blaster', ['x', 'y', 'angle', 'type', 'duration'], {
    angle: numberField('起始角度', 0), duration: integerField('退场至光束淡出的帧数', 35, 0),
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
  loop: editorObject('for 循环', ['x', 'y', 'angle'], {}, ['x', 'y', 'angle']),
  presetInstance: editorObject('预设对象', ['x', 'y', 'angle'], {
    angle: numberField('角度', 0),
    presetId: { ...integerField('预设', 0, 1), editable: false }
  })
});
const specialKinds = new Set(['soulRed', 'soulBlue', 'soulGravity', 'boneWall', 'blaster', 'platform', 'texture', 'audio', 'camera', 'parent', 'loop', 'presetInstance']);
const isSoul = (b) => ['soulRed', 'soulBlue', 'soulGravity'].includes(b.kind);
const isMediaObject = (b) => b.kind === 'texture' || b.kind === 'audio';
/* 普通骨头统一支持透明度缓动：导出写 image_alpha，属性面板不单列（只通过缓动起点指定） */
for (const [kind, definition] of Object.entries(boneDefinitions)) {
  if (specialKinds.has(kind) || !definition.parameters?.x || !Array.isArray(definition.tweenable)) continue;
  if (!definition.parameters.alpha) {
    definition.parameters.alpha = {
      label: '透明度', type: 'number', default: 1, minimum: 0, maximum: 1,
      editable: false, gmlInstanceProperty: 'image_alpha'
    };
  }
  if (!definition.tweenable.includes('alpha')) definition.tweenable.push('alpha');
}

export { boneDefinitions, specialKinds, isSoul, isMediaObject, numberField, integerField };
