#!/usr/bin/env node
// AUTO-GENERATED BUNDLE — DO NOT EDIT.
// Source: mcp/noggin-mcp.mjs (+ inlined deps).
// Rebuild: node scripts/sync-skill.mjs

var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// mcp/node_modules/ajv/dist/compile/codegen/code.js
var require_code = __commonJS({
  "mcp/node_modules/ajv/dist/compile/codegen/code.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.regexpCode = exports.getEsmExportName = exports.getProperty = exports.safeStringify = exports.stringify = exports.strConcat = exports.addCodeArg = exports.str = exports._ = exports.nil = exports._Code = exports.Name = exports.IDENTIFIER = exports._CodeOrName = void 0;
    var _CodeOrName = class {
    };
    exports._CodeOrName = _CodeOrName;
    exports.IDENTIFIER = /^[a-z$_][a-z$_0-9]*$/i;
    var Name = class extends _CodeOrName {
      constructor(s) {
        super();
        if (!exports.IDENTIFIER.test(s))
          throw new Error("CodeGen: name must be a valid identifier");
        this.str = s;
      }
      toString() {
        return this.str;
      }
      emptyStr() {
        return false;
      }
      get names() {
        return { [this.str]: 1 };
      }
    };
    exports.Name = Name;
    var _Code = class extends _CodeOrName {
      constructor(code) {
        super();
        this._items = typeof code === "string" ? [code] : code;
      }
      toString() {
        return this.str;
      }
      emptyStr() {
        if (this._items.length > 1)
          return false;
        const item = this._items[0];
        return item === "" || item === '""';
      }
      get str() {
        var _a3;
        return (_a3 = this._str) !== null && _a3 !== void 0 ? _a3 : this._str = this._items.reduce((s, c) => `${s}${c}`, "");
      }
      get names() {
        var _a3;
        return (_a3 = this._names) !== null && _a3 !== void 0 ? _a3 : this._names = this._items.reduce((names, c) => {
          if (c instanceof Name)
            names[c.str] = (names[c.str] || 0) + 1;
          return names;
        }, {});
      }
    };
    exports._Code = _Code;
    exports.nil = new _Code("");
    function _(strs, ...args) {
      const code = [strs[0]];
      let i = 0;
      while (i < args.length) {
        addCodeArg(code, args[i]);
        code.push(strs[++i]);
      }
      return new _Code(code);
    }
    exports._ = _;
    var plus = new _Code("+");
    function str(strs, ...args) {
      const expr = [safeStringify(strs[0])];
      let i = 0;
      while (i < args.length) {
        expr.push(plus);
        addCodeArg(expr, args[i]);
        expr.push(plus, safeStringify(strs[++i]));
      }
      optimize(expr);
      return new _Code(expr);
    }
    exports.str = str;
    function addCodeArg(code, arg) {
      if (arg instanceof _Code)
        code.push(...arg._items);
      else if (arg instanceof Name)
        code.push(arg);
      else
        code.push(interpolate(arg));
    }
    exports.addCodeArg = addCodeArg;
    function optimize(expr) {
      let i = 1;
      while (i < expr.length - 1) {
        if (expr[i] === plus) {
          const res = mergeExprItems(expr[i - 1], expr[i + 1]);
          if (res !== void 0) {
            expr.splice(i - 1, 3, res);
            continue;
          }
          expr[i++] = "+";
        }
        i++;
      }
    }
    function mergeExprItems(a, b) {
      if (b === '""')
        return a;
      if (a === '""')
        return b;
      if (typeof a == "string") {
        if (b instanceof Name || a[a.length - 1] !== '"')
          return;
        if (typeof b != "string")
          return `${a.slice(0, -1)}${b}"`;
        if (b[0] === '"')
          return a.slice(0, -1) + b.slice(1);
        return;
      }
      if (typeof b == "string" && b[0] === '"' && !(a instanceof Name))
        return `"${a}${b.slice(1)}`;
      return;
    }
    function strConcat(c1, c2) {
      return c2.emptyStr() ? c1 : c1.emptyStr() ? c2 : str`${c1}${c2}`;
    }
    exports.strConcat = strConcat;
    function interpolate(x) {
      return typeof x == "number" || typeof x == "boolean" || x === null ? x : safeStringify(Array.isArray(x) ? x.join(",") : x);
    }
    function stringify(x) {
      return new _Code(safeStringify(x));
    }
    exports.stringify = stringify;
    function safeStringify(x) {
      return JSON.stringify(x).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    }
    exports.safeStringify = safeStringify;
    function getProperty(key) {
      return typeof key == "string" && exports.IDENTIFIER.test(key) ? new _Code(`.${key}`) : _`[${key}]`;
    }
    exports.getProperty = getProperty;
    function getEsmExportName(key) {
      if (typeof key == "string" && exports.IDENTIFIER.test(key)) {
        return new _Code(`${key}`);
      }
      throw new Error(`CodeGen: invalid export name: ${key}, use explicit $id name mapping`);
    }
    exports.getEsmExportName = getEsmExportName;
    function regexpCode(rx) {
      return new _Code(rx.toString());
    }
    exports.regexpCode = regexpCode;
  }
});

// mcp/node_modules/ajv/dist/compile/codegen/scope.js
var require_scope = __commonJS({
  "mcp/node_modules/ajv/dist/compile/codegen/scope.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.ValueScope = exports.ValueScopeName = exports.Scope = exports.varKinds = exports.UsedValueState = void 0;
    var code_1 = require_code();
    var ValueError = class extends Error {
      constructor(name) {
        super(`CodeGen: "code" for ${name} not defined`);
        this.value = name.value;
      }
    };
    var UsedValueState;
    (function(UsedValueState2) {
      UsedValueState2[UsedValueState2["Started"] = 0] = "Started";
      UsedValueState2[UsedValueState2["Completed"] = 1] = "Completed";
    })(UsedValueState || (exports.UsedValueState = UsedValueState = {}));
    exports.varKinds = {
      const: new code_1.Name("const"),
      let: new code_1.Name("let"),
      var: new code_1.Name("var")
    };
    var Scope = class {
      constructor({ prefixes, parent } = {}) {
        this._names = {};
        this._prefixes = prefixes;
        this._parent = parent;
      }
      toName(nameOrPrefix) {
        return nameOrPrefix instanceof code_1.Name ? nameOrPrefix : this.name(nameOrPrefix);
      }
      name(prefix) {
        return new code_1.Name(this._newName(prefix));
      }
      _newName(prefix) {
        const ng = this._names[prefix] || this._nameGroup(prefix);
        return `${prefix}${ng.index++}`;
      }
      _nameGroup(prefix) {
        var _a3, _b;
        if (((_b = (_a3 = this._parent) === null || _a3 === void 0 ? void 0 : _a3._prefixes) === null || _b === void 0 ? void 0 : _b.has(prefix)) || this._prefixes && !this._prefixes.has(prefix)) {
          throw new Error(`CodeGen: prefix "${prefix}" is not allowed in this scope`);
        }
        return this._names[prefix] = { prefix, index: 0 };
      }
    };
    exports.Scope = Scope;
    var ValueScopeName = class extends code_1.Name {
      constructor(prefix, nameStr) {
        super(nameStr);
        this.prefix = prefix;
      }
      setValue(value, { property, itemIndex }) {
        this.value = value;
        this.scopePath = (0, code_1._)`.${new code_1.Name(property)}[${itemIndex}]`;
      }
    };
    exports.ValueScopeName = ValueScopeName;
    var line = (0, code_1._)`\n`;
    var ValueScope = class extends Scope {
      constructor(opts) {
        super(opts);
        this._values = {};
        this._scope = opts.scope;
        this.opts = { ...opts, _n: opts.lines ? line : code_1.nil };
      }
      get() {
        return this._scope;
      }
      name(prefix) {
        return new ValueScopeName(prefix, this._newName(prefix));
      }
      value(nameOrPrefix, value) {
        var _a3;
        if (value.ref === void 0)
          throw new Error("CodeGen: ref must be passed in value");
        const name = this.toName(nameOrPrefix);
        const { prefix } = name;
        const valueKey = (_a3 = value.key) !== null && _a3 !== void 0 ? _a3 : value.ref;
        let vs = this._values[prefix];
        if (vs) {
          const _name = vs.get(valueKey);
          if (_name)
            return _name;
        } else {
          vs = this._values[prefix] = /* @__PURE__ */ new Map();
        }
        vs.set(valueKey, name);
        const s = this._scope[prefix] || (this._scope[prefix] = []);
        const itemIndex = s.length;
        s[itemIndex] = value.ref;
        name.setValue(value, { property: prefix, itemIndex });
        return name;
      }
      getValue(prefix, keyOrRef) {
        const vs = this._values[prefix];
        if (!vs)
          return;
        return vs.get(keyOrRef);
      }
      scopeRefs(scopeName, values = this._values) {
        return this._reduceValues(values, (name) => {
          if (name.scopePath === void 0)
            throw new Error(`CodeGen: name "${name}" has no value`);
          return (0, code_1._)`${scopeName}${name.scopePath}`;
        });
      }
      scopeCode(values = this._values, usedValues, getCode) {
        return this._reduceValues(values, (name) => {
          if (name.value === void 0)
            throw new Error(`CodeGen: name "${name}" has no value`);
          return name.value.code;
        }, usedValues, getCode);
      }
      _reduceValues(values, valueCode, usedValues = {}, getCode) {
        let code = code_1.nil;
        for (const prefix in values) {
          const vs = values[prefix];
          if (!vs)
            continue;
          const nameSet = usedValues[prefix] = usedValues[prefix] || /* @__PURE__ */ new Map();
          vs.forEach((name) => {
            if (nameSet.has(name))
              return;
            nameSet.set(name, UsedValueState.Started);
            let c = valueCode(name);
            if (c) {
              const def = this.opts.es5 ? exports.varKinds.var : exports.varKinds.const;
              code = (0, code_1._)`${code}${def} ${name} = ${c};${this.opts._n}`;
            } else if (c = getCode === null || getCode === void 0 ? void 0 : getCode(name)) {
              code = (0, code_1._)`${code}${c}${this.opts._n}`;
            } else {
              throw new ValueError(name);
            }
            nameSet.set(name, UsedValueState.Completed);
          });
        }
        return code;
      }
    };
    exports.ValueScope = ValueScope;
  }
});

// mcp/node_modules/ajv/dist/compile/codegen/index.js
var require_codegen = __commonJS({
  "mcp/node_modules/ajv/dist/compile/codegen/index.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.or = exports.and = exports.not = exports.CodeGen = exports.operators = exports.varKinds = exports.ValueScopeName = exports.ValueScope = exports.Scope = exports.Name = exports.regexpCode = exports.stringify = exports.getProperty = exports.nil = exports.strConcat = exports.str = exports._ = void 0;
    var code_1 = require_code();
    var scope_1 = require_scope();
    var code_2 = require_code();
    Object.defineProperty(exports, "_", { enumerable: true, get: function() {
      return code_2._;
    } });
    Object.defineProperty(exports, "str", { enumerable: true, get: function() {
      return code_2.str;
    } });
    Object.defineProperty(exports, "strConcat", { enumerable: true, get: function() {
      return code_2.strConcat;
    } });
    Object.defineProperty(exports, "nil", { enumerable: true, get: function() {
      return code_2.nil;
    } });
    Object.defineProperty(exports, "getProperty", { enumerable: true, get: function() {
      return code_2.getProperty;
    } });
    Object.defineProperty(exports, "stringify", { enumerable: true, get: function() {
      return code_2.stringify;
    } });
    Object.defineProperty(exports, "regexpCode", { enumerable: true, get: function() {
      return code_2.regexpCode;
    } });
    Object.defineProperty(exports, "Name", { enumerable: true, get: function() {
      return code_2.Name;
    } });
    var scope_2 = require_scope();
    Object.defineProperty(exports, "Scope", { enumerable: true, get: function() {
      return scope_2.Scope;
    } });
    Object.defineProperty(exports, "ValueScope", { enumerable: true, get: function() {
      return scope_2.ValueScope;
    } });
    Object.defineProperty(exports, "ValueScopeName", { enumerable: true, get: function() {
      return scope_2.ValueScopeName;
    } });
    Object.defineProperty(exports, "varKinds", { enumerable: true, get: function() {
      return scope_2.varKinds;
    } });
    exports.operators = {
      GT: new code_1._Code(">"),
      GTE: new code_1._Code(">="),
      LT: new code_1._Code("<"),
      LTE: new code_1._Code("<="),
      EQ: new code_1._Code("==="),
      NEQ: new code_1._Code("!=="),
      NOT: new code_1._Code("!"),
      OR: new code_1._Code("||"),
      AND: new code_1._Code("&&"),
      ADD: new code_1._Code("+")
    };
    var Node = class {
      optimizeNodes() {
        return this;
      }
      optimizeNames(_names, _constants) {
        return this;
      }
    };
    var Def = class extends Node {
      constructor(varKind, name, rhs) {
        super();
        this.varKind = varKind;
        this.name = name;
        this.rhs = rhs;
      }
      render({ es5, _n }) {
        const varKind = es5 ? scope_1.varKinds.var : this.varKind;
        const rhs = this.rhs === void 0 ? "" : ` = ${this.rhs}`;
        return `${varKind} ${this.name}${rhs};` + _n;
      }
      optimizeNames(names, constants) {
        if (!names[this.name.str])
          return;
        if (this.rhs)
          this.rhs = optimizeExpr(this.rhs, names, constants);
        return this;
      }
      get names() {
        return this.rhs instanceof code_1._CodeOrName ? this.rhs.names : {};
      }
    };
    var Assign = class extends Node {
      constructor(lhs, rhs, sideEffects) {
        super();
        this.lhs = lhs;
        this.rhs = rhs;
        this.sideEffects = sideEffects;
      }
      render({ _n }) {
        return `${this.lhs} = ${this.rhs};` + _n;
      }
      optimizeNames(names, constants) {
        if (this.lhs instanceof code_1.Name && !names[this.lhs.str] && !this.sideEffects)
          return;
        this.rhs = optimizeExpr(this.rhs, names, constants);
        return this;
      }
      get names() {
        const names = this.lhs instanceof code_1.Name ? {} : { ...this.lhs.names };
        return addExprNames(names, this.rhs);
      }
    };
    var AssignOp = class extends Assign {
      constructor(lhs, op, rhs, sideEffects) {
        super(lhs, rhs, sideEffects);
        this.op = op;
      }
      render({ _n }) {
        return `${this.lhs} ${this.op}= ${this.rhs};` + _n;
      }
    };
    var Label = class extends Node {
      constructor(label) {
        super();
        this.label = label;
        this.names = {};
      }
      render({ _n }) {
        return `${this.label}:` + _n;
      }
    };
    var Break = class extends Node {
      constructor(label) {
        super();
        this.label = label;
        this.names = {};
      }
      render({ _n }) {
        const label = this.label ? ` ${this.label}` : "";
        return `break${label};` + _n;
      }
    };
    var Throw = class extends Node {
      constructor(error2) {
        super();
        this.error = error2;
      }
      render({ _n }) {
        return `throw ${this.error};` + _n;
      }
      get names() {
        return this.error.names;
      }
    };
    var AnyCode = class extends Node {
      constructor(code) {
        super();
        this.code = code;
      }
      render({ _n }) {
        return `${this.code};` + _n;
      }
      optimizeNodes() {
        return `${this.code}` ? this : void 0;
      }
      optimizeNames(names, constants) {
        this.code = optimizeExpr(this.code, names, constants);
        return this;
      }
      get names() {
        return this.code instanceof code_1._CodeOrName ? this.code.names : {};
      }
    };
    var ParentNode = class extends Node {
      constructor(nodes = []) {
        super();
        this.nodes = nodes;
      }
      render(opts) {
        return this.nodes.reduce((code, n) => code + n.render(opts), "");
      }
      optimizeNodes() {
        const { nodes } = this;
        let i = nodes.length;
        while (i--) {
          const n = nodes[i].optimizeNodes();
          if (Array.isArray(n))
            nodes.splice(i, 1, ...n);
          else if (n)
            nodes[i] = n;
          else
            nodes.splice(i, 1);
        }
        return nodes.length > 0 ? this : void 0;
      }
      optimizeNames(names, constants) {
        const { nodes } = this;
        let i = nodes.length;
        while (i--) {
          const n = nodes[i];
          if (n.optimizeNames(names, constants))
            continue;
          subtractNames(names, n.names);
          nodes.splice(i, 1);
        }
        return nodes.length > 0 ? this : void 0;
      }
      get names() {
        return this.nodes.reduce((names, n) => addNames(names, n.names), {});
      }
    };
    var BlockNode = class extends ParentNode {
      render(opts) {
        return "{" + opts._n + super.render(opts) + "}" + opts._n;
      }
    };
    var Root = class extends ParentNode {
    };
    var Else = class extends BlockNode {
    };
    Else.kind = "else";
    var If = class _If extends BlockNode {
      constructor(condition, nodes) {
        super(nodes);
        this.condition = condition;
      }
      render(opts) {
        let code = `if(${this.condition})` + super.render(opts);
        if (this.else)
          code += "else " + this.else.render(opts);
        return code;
      }
      optimizeNodes() {
        super.optimizeNodes();
        const cond = this.condition;
        if (cond === true)
          return this.nodes;
        let e = this.else;
        if (e) {
          const ns = e.optimizeNodes();
          e = this.else = Array.isArray(ns) ? new Else(ns) : ns;
        }
        if (e) {
          if (cond === false)
            return e instanceof _If ? e : e.nodes;
          if (this.nodes.length)
            return this;
          return new _If(not(cond), e instanceof _If ? [e] : e.nodes);
        }
        if (cond === false || !this.nodes.length)
          return void 0;
        return this;
      }
      optimizeNames(names, constants) {
        var _a3;
        this.else = (_a3 = this.else) === null || _a3 === void 0 ? void 0 : _a3.optimizeNames(names, constants);
        if (!(super.optimizeNames(names, constants) || this.else))
          return;
        this.condition = optimizeExpr(this.condition, names, constants);
        return this;
      }
      get names() {
        const names = super.names;
        addExprNames(names, this.condition);
        if (this.else)
          addNames(names, this.else.names);
        return names;
      }
    };
    If.kind = "if";
    var For = class extends BlockNode {
    };
    For.kind = "for";
    var ForLoop = class extends For {
      constructor(iteration) {
        super();
        this.iteration = iteration;
      }
      render(opts) {
        return `for(${this.iteration})` + super.render(opts);
      }
      optimizeNames(names, constants) {
        if (!super.optimizeNames(names, constants))
          return;
        this.iteration = optimizeExpr(this.iteration, names, constants);
        return this;
      }
      get names() {
        return addNames(super.names, this.iteration.names);
      }
    };
    var ForRange = class extends For {
      constructor(varKind, name, from, to) {
        super();
        this.varKind = varKind;
        this.name = name;
        this.from = from;
        this.to = to;
      }
      render(opts) {
        const varKind = opts.es5 ? scope_1.varKinds.var : this.varKind;
        const { name, from, to } = this;
        return `for(${varKind} ${name}=${from}; ${name}<${to}; ${name}++)` + super.render(opts);
      }
      get names() {
        const names = addExprNames(super.names, this.from);
        return addExprNames(names, this.to);
      }
    };
    var ForIter = class extends For {
      constructor(loop, varKind, name, iterable) {
        super();
        this.loop = loop;
        this.varKind = varKind;
        this.name = name;
        this.iterable = iterable;
      }
      render(opts) {
        return `for(${this.varKind} ${this.name} ${this.loop} ${this.iterable})` + super.render(opts);
      }
      optimizeNames(names, constants) {
        if (!super.optimizeNames(names, constants))
          return;
        this.iterable = optimizeExpr(this.iterable, names, constants);
        return this;
      }
      get names() {
        return addNames(super.names, this.iterable.names);
      }
    };
    var Func = class extends BlockNode {
      constructor(name, args, async) {
        super();
        this.name = name;
        this.args = args;
        this.async = async;
      }
      render(opts) {
        const _async = this.async ? "async " : "";
        return `${_async}function ${this.name}(${this.args})` + super.render(opts);
      }
    };
    Func.kind = "func";
    var Return = class extends ParentNode {
      render(opts) {
        return "return " + super.render(opts);
      }
    };
    Return.kind = "return";
    var Try = class extends BlockNode {
      render(opts) {
        let code = "try" + super.render(opts);
        if (this.catch)
          code += this.catch.render(opts);
        if (this.finally)
          code += this.finally.render(opts);
        return code;
      }
      optimizeNodes() {
        var _a3, _b;
        super.optimizeNodes();
        (_a3 = this.catch) === null || _a3 === void 0 ? void 0 : _a3.optimizeNodes();
        (_b = this.finally) === null || _b === void 0 ? void 0 : _b.optimizeNodes();
        return this;
      }
      optimizeNames(names, constants) {
        var _a3, _b;
        super.optimizeNames(names, constants);
        (_a3 = this.catch) === null || _a3 === void 0 ? void 0 : _a3.optimizeNames(names, constants);
        (_b = this.finally) === null || _b === void 0 ? void 0 : _b.optimizeNames(names, constants);
        return this;
      }
      get names() {
        const names = super.names;
        if (this.catch)
          addNames(names, this.catch.names);
        if (this.finally)
          addNames(names, this.finally.names);
        return names;
      }
    };
    var Catch = class extends BlockNode {
      constructor(error2) {
        super();
        this.error = error2;
      }
      render(opts) {
        return `catch(${this.error})` + super.render(opts);
      }
    };
    Catch.kind = "catch";
    var Finally = class extends BlockNode {
      render(opts) {
        return "finally" + super.render(opts);
      }
    };
    Finally.kind = "finally";
    var CodeGen = class {
      constructor(extScope, opts = {}) {
        this._values = {};
        this._blockStarts = [];
        this._constants = {};
        this.opts = { ...opts, _n: opts.lines ? "\n" : "" };
        this._extScope = extScope;
        this._scope = new scope_1.Scope({ parent: extScope });
        this._nodes = [new Root()];
      }
      toString() {
        return this._root.render(this.opts);
      }
      // returns unique name in the internal scope
      name(prefix) {
        return this._scope.name(prefix);
      }
      // reserves unique name in the external scope
      scopeName(prefix) {
        return this._extScope.name(prefix);
      }
      // reserves unique name in the external scope and assigns value to it
      scopeValue(prefixOrName, value) {
        const name = this._extScope.value(prefixOrName, value);
        const vs = this._values[name.prefix] || (this._values[name.prefix] = /* @__PURE__ */ new Set());
        vs.add(name);
        return name;
      }
      getScopeValue(prefix, keyOrRef) {
        return this._extScope.getValue(prefix, keyOrRef);
      }
      // return code that assigns values in the external scope to the names that are used internally
      // (same names that were returned by gen.scopeName or gen.scopeValue)
      scopeRefs(scopeName) {
        return this._extScope.scopeRefs(scopeName, this._values);
      }
      scopeCode() {
        return this._extScope.scopeCode(this._values);
      }
      _def(varKind, nameOrPrefix, rhs, constant) {
        const name = this._scope.toName(nameOrPrefix);
        if (rhs !== void 0 && constant)
          this._constants[name.str] = rhs;
        this._leafNode(new Def(varKind, name, rhs));
        return name;
      }
      // `const` declaration (`var` in es5 mode)
      const(nameOrPrefix, rhs, _constant) {
        return this._def(scope_1.varKinds.const, nameOrPrefix, rhs, _constant);
      }
      // `let` declaration with optional assignment (`var` in es5 mode)
      let(nameOrPrefix, rhs, _constant) {
        return this._def(scope_1.varKinds.let, nameOrPrefix, rhs, _constant);
      }
      // `var` declaration with optional assignment
      var(nameOrPrefix, rhs, _constant) {
        return this._def(scope_1.varKinds.var, nameOrPrefix, rhs, _constant);
      }
      // assignment code
      assign(lhs, rhs, sideEffects) {
        return this._leafNode(new Assign(lhs, rhs, sideEffects));
      }
      // `+=` code
      add(lhs, rhs) {
        return this._leafNode(new AssignOp(lhs, exports.operators.ADD, rhs));
      }
      // appends passed SafeExpr to code or executes Block
      code(c) {
        if (typeof c == "function")
          c();
        else if (c !== code_1.nil)
          this._leafNode(new AnyCode(c));
        return this;
      }
      // returns code for object literal for the passed argument list of key-value pairs
      object(...keyValues) {
        const code = ["{"];
        for (const [key, value] of keyValues) {
          if (code.length > 1)
            code.push(",");
          code.push(key);
          if (key !== value || this.opts.es5) {
            code.push(":");
            (0, code_1.addCodeArg)(code, value);
          }
        }
        code.push("}");
        return new code_1._Code(code);
      }
      // `if` clause (or statement if `thenBody` and, optionally, `elseBody` are passed)
      if(condition, thenBody, elseBody) {
        this._blockNode(new If(condition));
        if (thenBody && elseBody) {
          this.code(thenBody).else().code(elseBody).endIf();
        } else if (thenBody) {
          this.code(thenBody).endIf();
        } else if (elseBody) {
          throw new Error('CodeGen: "else" body without "then" body');
        }
        return this;
      }
      // `else if` clause - invalid without `if` or after `else` clauses
      elseIf(condition) {
        return this._elseNode(new If(condition));
      }
      // `else` clause - only valid after `if` or `else if` clauses
      else() {
        return this._elseNode(new Else());
      }
      // end `if` statement (needed if gen.if was used only with condition)
      endIf() {
        return this._endBlockNode(If, Else);
      }
      _for(node, forBody) {
        this._blockNode(node);
        if (forBody)
          this.code(forBody).endFor();
        return this;
      }
      // a generic `for` clause (or statement if `forBody` is passed)
      for(iteration, forBody) {
        return this._for(new ForLoop(iteration), forBody);
      }
      // `for` statement for a range of values
      forRange(nameOrPrefix, from, to, forBody, varKind = this.opts.es5 ? scope_1.varKinds.var : scope_1.varKinds.let) {
        const name = this._scope.toName(nameOrPrefix);
        return this._for(new ForRange(varKind, name, from, to), () => forBody(name));
      }
      // `for-of` statement (in es5 mode replace with a normal for loop)
      forOf(nameOrPrefix, iterable, forBody, varKind = scope_1.varKinds.const) {
        const name = this._scope.toName(nameOrPrefix);
        if (this.opts.es5) {
          const arr = iterable instanceof code_1.Name ? iterable : this.var("_arr", iterable);
          return this.forRange("_i", 0, (0, code_1._)`${arr}.length`, (i) => {
            this.var(name, (0, code_1._)`${arr}[${i}]`);
            forBody(name);
          });
        }
        return this._for(new ForIter("of", varKind, name, iterable), () => forBody(name));
      }
      // `for-in` statement.
      // With option `ownProperties` replaced with a `for-of` loop for object keys
      forIn(nameOrPrefix, obj, forBody, varKind = this.opts.es5 ? scope_1.varKinds.var : scope_1.varKinds.const) {
        if (this.opts.ownProperties) {
          return this.forOf(nameOrPrefix, (0, code_1._)`Object.keys(${obj})`, forBody);
        }
        const name = this._scope.toName(nameOrPrefix);
        return this._for(new ForIter("in", varKind, name, obj), () => forBody(name));
      }
      // end `for` loop
      endFor() {
        return this._endBlockNode(For);
      }
      // `label` statement
      label(label) {
        return this._leafNode(new Label(label));
      }
      // `break` statement
      break(label) {
        return this._leafNode(new Break(label));
      }
      // `return` statement
      return(value) {
        const node = new Return();
        this._blockNode(node);
        this.code(value);
        if (node.nodes.length !== 1)
          throw new Error('CodeGen: "return" should have one node');
        return this._endBlockNode(Return);
      }
      // `try` statement
      try(tryBody, catchCode, finallyCode) {
        if (!catchCode && !finallyCode)
          throw new Error('CodeGen: "try" without "catch" and "finally"');
        const node = new Try();
        this._blockNode(node);
        this.code(tryBody);
        if (catchCode) {
          const error2 = this.name("e");
          this._currNode = node.catch = new Catch(error2);
          catchCode(error2);
        }
        if (finallyCode) {
          this._currNode = node.finally = new Finally();
          this.code(finallyCode);
        }
        return this._endBlockNode(Catch, Finally);
      }
      // `throw` statement
      throw(error2) {
        return this._leafNode(new Throw(error2));
      }
      // start self-balancing block
      block(body, nodeCount) {
        this._blockStarts.push(this._nodes.length);
        if (body)
          this.code(body).endBlock(nodeCount);
        return this;
      }
      // end the current self-balancing block
      endBlock(nodeCount) {
        const len = this._blockStarts.pop();
        if (len === void 0)
          throw new Error("CodeGen: not in self-balancing block");
        const toClose = this._nodes.length - len;
        if (toClose < 0 || nodeCount !== void 0 && toClose !== nodeCount) {
          throw new Error(`CodeGen: wrong number of nodes: ${toClose} vs ${nodeCount} expected`);
        }
        this._nodes.length = len;
        return this;
      }
      // `function` heading (or definition if funcBody is passed)
      func(name, args = code_1.nil, async, funcBody) {
        this._blockNode(new Func(name, args, async));
        if (funcBody)
          this.code(funcBody).endFunc();
        return this;
      }
      // end function definition
      endFunc() {
        return this._endBlockNode(Func);
      }
      optimize(n = 1) {
        while (n-- > 0) {
          this._root.optimizeNodes();
          this._root.optimizeNames(this._root.names, this._constants);
        }
      }
      _leafNode(node) {
        this._currNode.nodes.push(node);
        return this;
      }
      _blockNode(node) {
        this._currNode.nodes.push(node);
        this._nodes.push(node);
      }
      _endBlockNode(N1, N2) {
        const n = this._currNode;
        if (n instanceof N1 || N2 && n instanceof N2) {
          this._nodes.pop();
          return this;
        }
        throw new Error(`CodeGen: not in block "${N2 ? `${N1.kind}/${N2.kind}` : N1.kind}"`);
      }
      _elseNode(node) {
        const n = this._currNode;
        if (!(n instanceof If)) {
          throw new Error('CodeGen: "else" without "if"');
        }
        this._currNode = n.else = node;
        return this;
      }
      get _root() {
        return this._nodes[0];
      }
      get _currNode() {
        const ns = this._nodes;
        return ns[ns.length - 1];
      }
      set _currNode(node) {
        const ns = this._nodes;
        ns[ns.length - 1] = node;
      }
    };
    exports.CodeGen = CodeGen;
    function addNames(names, from) {
      for (const n in from)
        names[n] = (names[n] || 0) + (from[n] || 0);
      return names;
    }
    function addExprNames(names, from) {
      return from instanceof code_1._CodeOrName ? addNames(names, from.names) : names;
    }
    function optimizeExpr(expr, names, constants) {
      if (expr instanceof code_1.Name)
        return replaceName(expr);
      if (!canOptimize(expr))
        return expr;
      return new code_1._Code(expr._items.reduce((items, c) => {
        if (c instanceof code_1.Name)
          c = replaceName(c);
        if (c instanceof code_1._Code)
          items.push(...c._items);
        else
          items.push(c);
        return items;
      }, []));
      function replaceName(n) {
        const c = constants[n.str];
        if (c === void 0 || names[n.str] !== 1)
          return n;
        delete names[n.str];
        return c;
      }
      function canOptimize(e) {
        return e instanceof code_1._Code && e._items.some((c) => c instanceof code_1.Name && names[c.str] === 1 && constants[c.str] !== void 0);
      }
    }
    function subtractNames(names, from) {
      for (const n in from)
        names[n] = (names[n] || 0) - (from[n] || 0);
    }
    function not(x) {
      return typeof x == "boolean" || typeof x == "number" || x === null ? !x : (0, code_1._)`!${par(x)}`;
    }
    exports.not = not;
    var andCode = mappend(exports.operators.AND);
    function and(...args) {
      return args.reduce(andCode);
    }
    exports.and = and;
    var orCode = mappend(exports.operators.OR);
    function or(...args) {
      return args.reduce(orCode);
    }
    exports.or = or;
    function mappend(op) {
      return (x, y) => x === code_1.nil ? y : y === code_1.nil ? x : (0, code_1._)`${par(x)} ${op} ${par(y)}`;
    }
    function par(x) {
      return x instanceof code_1.Name ? x : (0, code_1._)`(${x})`;
    }
  }
});

// mcp/node_modules/ajv/dist/compile/util.js
var require_util = __commonJS({
  "mcp/node_modules/ajv/dist/compile/util.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.checkStrictMode = exports.getErrorPath = exports.Type = exports.useFunc = exports.setEvaluated = exports.evaluatedPropsToName = exports.mergeEvaluated = exports.eachItem = exports.unescapeJsonPointer = exports.escapeJsonPointer = exports.escapeFragment = exports.unescapeFragment = exports.schemaRefOrVal = exports.schemaHasRulesButRef = exports.schemaHasRules = exports.checkUnknownRules = exports.alwaysValidSchema = exports.toHash = void 0;
    var codegen_1 = require_codegen();
    var code_1 = require_code();
    function toHash(arr) {
      const hash = {};
      for (const item of arr)
        hash[item] = true;
      return hash;
    }
    exports.toHash = toHash;
    function alwaysValidSchema(it, schema) {
      if (typeof schema == "boolean")
        return schema;
      if (Object.keys(schema).length === 0)
        return true;
      checkUnknownRules(it, schema);
      return !schemaHasRules(schema, it.self.RULES.all);
    }
    exports.alwaysValidSchema = alwaysValidSchema;
    function checkUnknownRules(it, schema = it.schema) {
      const { opts, self } = it;
      if (!opts.strictSchema)
        return;
      if (typeof schema === "boolean")
        return;
      const rules = self.RULES.keywords;
      for (const key in schema) {
        if (!rules[key])
          checkStrictMode(it, `unknown keyword: "${key}"`);
      }
    }
    exports.checkUnknownRules = checkUnknownRules;
    function schemaHasRules(schema, rules) {
      if (typeof schema == "boolean")
        return !schema;
      for (const key in schema)
        if (rules[key])
          return true;
      return false;
    }
    exports.schemaHasRules = schemaHasRules;
    function schemaHasRulesButRef(schema, RULES) {
      if (typeof schema == "boolean")
        return !schema;
      for (const key in schema)
        if (key !== "$ref" && RULES.all[key])
          return true;
      return false;
    }
    exports.schemaHasRulesButRef = schemaHasRulesButRef;
    function schemaRefOrVal({ topSchemaRef, schemaPath }, schema, keyword, $data) {
      if (!$data) {
        if (typeof schema == "number" || typeof schema == "boolean")
          return schema;
        if (typeof schema == "string")
          return (0, codegen_1._)`${schema}`;
      }
      return (0, codegen_1._)`${topSchemaRef}${schemaPath}${(0, codegen_1.getProperty)(keyword)}`;
    }
    exports.schemaRefOrVal = schemaRefOrVal;
    function unescapeFragment(str) {
      return unescapeJsonPointer(decodeURIComponent(str));
    }
    exports.unescapeFragment = unescapeFragment;
    function escapeFragment(str) {
      return encodeURIComponent(escapeJsonPointer(str));
    }
    exports.escapeFragment = escapeFragment;
    function escapeJsonPointer(str) {
      if (typeof str == "number")
        return `${str}`;
      return str.replace(/~/g, "~0").replace(/\//g, "~1");
    }
    exports.escapeJsonPointer = escapeJsonPointer;
    function unescapeJsonPointer(str) {
      return str.replace(/~1/g, "/").replace(/~0/g, "~");
    }
    exports.unescapeJsonPointer = unescapeJsonPointer;
    function eachItem(xs, f) {
      if (Array.isArray(xs)) {
        for (const x of xs)
          f(x);
      } else {
        f(xs);
      }
    }
    exports.eachItem = eachItem;
    function makeMergeEvaluated({ mergeNames, mergeToName, mergeValues: mergeValues2, resultToName }) {
      return (gen, from, to, toName) => {
        const res = to === void 0 ? from : to instanceof codegen_1.Name ? (from instanceof codegen_1.Name ? mergeNames(gen, from, to) : mergeToName(gen, from, to), to) : from instanceof codegen_1.Name ? (mergeToName(gen, to, from), from) : mergeValues2(from, to);
        return toName === codegen_1.Name && !(res instanceof codegen_1.Name) ? resultToName(gen, res) : res;
      };
    }
    exports.mergeEvaluated = {
      props: makeMergeEvaluated({
        mergeNames: (gen, from, to) => gen.if((0, codegen_1._)`${to} !== true && ${from} !== undefined`, () => {
          gen.if((0, codegen_1._)`${from} === true`, () => gen.assign(to, true), () => gen.assign(to, (0, codegen_1._)`${to} || {}`).code((0, codegen_1._)`Object.assign(${to}, ${from})`));
        }),
        mergeToName: (gen, from, to) => gen.if((0, codegen_1._)`${to} !== true`, () => {
          if (from === true) {
            gen.assign(to, true);
          } else {
            gen.assign(to, (0, codegen_1._)`${to} || {}`);
            setEvaluated(gen, to, from);
          }
        }),
        mergeValues: (from, to) => from === true ? true : { ...from, ...to },
        resultToName: evaluatedPropsToName
      }),
      items: makeMergeEvaluated({
        mergeNames: (gen, from, to) => gen.if((0, codegen_1._)`${to} !== true && ${from} !== undefined`, () => gen.assign(to, (0, codegen_1._)`${from} === true ? true : ${to} > ${from} ? ${to} : ${from}`)),
        mergeToName: (gen, from, to) => gen.if((0, codegen_1._)`${to} !== true`, () => gen.assign(to, from === true ? true : (0, codegen_1._)`${to} > ${from} ? ${to} : ${from}`)),
        mergeValues: (from, to) => from === true ? true : Math.max(from, to),
        resultToName: (gen, items) => gen.var("items", items)
      })
    };
    function evaluatedPropsToName(gen, ps) {
      if (ps === true)
        return gen.var("props", true);
      const props = gen.var("props", (0, codegen_1._)`{}`);
      if (ps !== void 0)
        setEvaluated(gen, props, ps);
      return props;
    }
    exports.evaluatedPropsToName = evaluatedPropsToName;
    function setEvaluated(gen, props, ps) {
      Object.keys(ps).forEach((p) => gen.assign((0, codegen_1._)`${props}${(0, codegen_1.getProperty)(p)}`, true));
    }
    exports.setEvaluated = setEvaluated;
    var snippets = {};
    function useFunc(gen, f) {
      return gen.scopeValue("func", {
        ref: f,
        code: snippets[f.code] || (snippets[f.code] = new code_1._Code(f.code))
      });
    }
    exports.useFunc = useFunc;
    var Type2;
    (function(Type3) {
      Type3[Type3["Num"] = 0] = "Num";
      Type3[Type3["Str"] = 1] = "Str";
    })(Type2 || (exports.Type = Type2 = {}));
    function getErrorPath(dataProp, dataPropType, jsPropertySyntax) {
      if (dataProp instanceof codegen_1.Name) {
        const isNumber = dataPropType === Type2.Num;
        return jsPropertySyntax ? isNumber ? (0, codegen_1._)`"[" + ${dataProp} + "]"` : (0, codegen_1._)`"['" + ${dataProp} + "']"` : isNumber ? (0, codegen_1._)`"/" + ${dataProp}` : (0, codegen_1._)`"/" + ${dataProp}.replace(/~/g, "~0").replace(/\\//g, "~1")`;
      }
      return jsPropertySyntax ? (0, codegen_1.getProperty)(dataProp).toString() : "/" + escapeJsonPointer(dataProp);
    }
    exports.getErrorPath = getErrorPath;
    function checkStrictMode(it, msg, mode = it.opts.strictSchema) {
      if (!mode)
        return;
      msg = `strict mode: ${msg}`;
      if (mode === true)
        throw new Error(msg);
      it.self.logger.warn(msg);
    }
    exports.checkStrictMode = checkStrictMode;
  }
});

// mcp/node_modules/ajv/dist/compile/names.js
var require_names = __commonJS({
  "mcp/node_modules/ajv/dist/compile/names.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var names = {
      // validation function arguments
      data: new codegen_1.Name("data"),
      // data passed to validation function
      // args passed from referencing schema
      valCxt: new codegen_1.Name("valCxt"),
      // validation/data context - should not be used directly, it is destructured to the names below
      instancePath: new codegen_1.Name("instancePath"),
      parentData: new codegen_1.Name("parentData"),
      parentDataProperty: new codegen_1.Name("parentDataProperty"),
      rootData: new codegen_1.Name("rootData"),
      // root data - same as the data passed to the first/top validation function
      dynamicAnchors: new codegen_1.Name("dynamicAnchors"),
      // used to support recursiveRef and dynamicRef
      // function scoped variables
      vErrors: new codegen_1.Name("vErrors"),
      // null or array of validation errors
      errors: new codegen_1.Name("errors"),
      // counter of validation errors
      this: new codegen_1.Name("this"),
      // "globals"
      self: new codegen_1.Name("self"),
      scope: new codegen_1.Name("scope"),
      // JTD serialize/parse name for JSON string and position
      json: new codegen_1.Name("json"),
      jsonPos: new codegen_1.Name("jsonPos"),
      jsonLen: new codegen_1.Name("jsonLen"),
      jsonPart: new codegen_1.Name("jsonPart")
    };
    exports.default = names;
  }
});

// mcp/node_modules/ajv/dist/compile/errors.js
var require_errors = __commonJS({
  "mcp/node_modules/ajv/dist/compile/errors.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.extendErrors = exports.resetErrorsCount = exports.reportExtraError = exports.reportError = exports.keyword$DataError = exports.keywordError = void 0;
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var names_1 = require_names();
    exports.keywordError = {
      message: ({ keyword }) => (0, codegen_1.str)`must pass "${keyword}" keyword validation`
    };
    exports.keyword$DataError = {
      message: ({ keyword, schemaType }) => schemaType ? (0, codegen_1.str)`"${keyword}" keyword must be ${schemaType} ($data)` : (0, codegen_1.str)`"${keyword}" keyword is invalid ($data)`
    };
    function reportError(cxt, error2 = exports.keywordError, errorPaths, overrideAllErrors) {
      const { it } = cxt;
      const { gen, compositeRule, allErrors } = it;
      const errObj = errorObjectCode(cxt, error2, errorPaths);
      if (overrideAllErrors !== null && overrideAllErrors !== void 0 ? overrideAllErrors : compositeRule || allErrors) {
        addError(gen, errObj);
      } else {
        returnErrors(it, (0, codegen_1._)`[${errObj}]`);
      }
    }
    exports.reportError = reportError;
    function reportExtraError(cxt, error2 = exports.keywordError, errorPaths) {
      const { it } = cxt;
      const { gen, compositeRule, allErrors } = it;
      const errObj = errorObjectCode(cxt, error2, errorPaths);
      addError(gen, errObj);
      if (!(compositeRule || allErrors)) {
        returnErrors(it, names_1.default.vErrors);
      }
    }
    exports.reportExtraError = reportExtraError;
    function resetErrorsCount(gen, errsCount) {
      gen.assign(names_1.default.errors, errsCount);
      gen.if((0, codegen_1._)`${names_1.default.vErrors} !== null`, () => gen.if(errsCount, () => gen.assign((0, codegen_1._)`${names_1.default.vErrors}.length`, errsCount), () => gen.assign(names_1.default.vErrors, null)));
    }
    exports.resetErrorsCount = resetErrorsCount;
    function extendErrors({ gen, keyword, schemaValue, data, errsCount, it }) {
      if (errsCount === void 0)
        throw new Error("ajv implementation error");
      const err = gen.name("err");
      gen.forRange("i", errsCount, names_1.default.errors, (i) => {
        gen.const(err, (0, codegen_1._)`${names_1.default.vErrors}[${i}]`);
        gen.if((0, codegen_1._)`${err}.instancePath === undefined`, () => gen.assign((0, codegen_1._)`${err}.instancePath`, (0, codegen_1.strConcat)(names_1.default.instancePath, it.errorPath)));
        gen.assign((0, codegen_1._)`${err}.schemaPath`, (0, codegen_1.str)`${it.errSchemaPath}/${keyword}`);
        if (it.opts.verbose) {
          gen.assign((0, codegen_1._)`${err}.schema`, schemaValue);
          gen.assign((0, codegen_1._)`${err}.data`, data);
        }
      });
    }
    exports.extendErrors = extendErrors;
    function addError(gen, errObj) {
      const err = gen.const("err", errObj);
      gen.if((0, codegen_1._)`${names_1.default.vErrors} === null`, () => gen.assign(names_1.default.vErrors, (0, codegen_1._)`[${err}]`), (0, codegen_1._)`${names_1.default.vErrors}.push(${err})`);
      gen.code((0, codegen_1._)`${names_1.default.errors}++`);
    }
    function returnErrors(it, errs) {
      const { gen, validateName, schemaEnv } = it;
      if (schemaEnv.$async) {
        gen.throw((0, codegen_1._)`new ${it.ValidationError}(${errs})`);
      } else {
        gen.assign((0, codegen_1._)`${validateName}.errors`, errs);
        gen.return(false);
      }
    }
    var E = {
      keyword: new codegen_1.Name("keyword"),
      schemaPath: new codegen_1.Name("schemaPath"),
      // also used in JTD errors
      params: new codegen_1.Name("params"),
      propertyName: new codegen_1.Name("propertyName"),
      message: new codegen_1.Name("message"),
      schema: new codegen_1.Name("schema"),
      parentSchema: new codegen_1.Name("parentSchema")
    };
    function errorObjectCode(cxt, error2, errorPaths) {
      const { createErrors } = cxt.it;
      if (createErrors === false)
        return (0, codegen_1._)`{}`;
      return errorObject(cxt, error2, errorPaths);
    }
    function errorObject(cxt, error2, errorPaths = {}) {
      const { gen, it } = cxt;
      const keyValues = [
        errorInstancePath(it, errorPaths),
        errorSchemaPath(cxt, errorPaths)
      ];
      extraErrorProps(cxt, error2, keyValues);
      return gen.object(...keyValues);
    }
    function errorInstancePath({ errorPath }, { instancePath }) {
      const instPath = instancePath ? (0, codegen_1.str)`${errorPath}${(0, util_1.getErrorPath)(instancePath, util_1.Type.Str)}` : errorPath;
      return [names_1.default.instancePath, (0, codegen_1.strConcat)(names_1.default.instancePath, instPath)];
    }
    function errorSchemaPath({ keyword, it: { errSchemaPath } }, { schemaPath, parentSchema }) {
      let schPath = parentSchema ? errSchemaPath : (0, codegen_1.str)`${errSchemaPath}/${keyword}`;
      if (schemaPath) {
        schPath = (0, codegen_1.str)`${schPath}${(0, util_1.getErrorPath)(schemaPath, util_1.Type.Str)}`;
      }
      return [E.schemaPath, schPath];
    }
    function extraErrorProps(cxt, { params, message }, keyValues) {
      const { keyword, data, schemaValue, it } = cxt;
      const { opts, propertyName, topSchemaRef, schemaPath } = it;
      keyValues.push([E.keyword, keyword], [E.params, typeof params == "function" ? params(cxt) : params || (0, codegen_1._)`{}`]);
      if (opts.messages) {
        keyValues.push([E.message, typeof message == "function" ? message(cxt) : message]);
      }
      if (opts.verbose) {
        keyValues.push([E.schema, schemaValue], [E.parentSchema, (0, codegen_1._)`${topSchemaRef}${schemaPath}`], [names_1.default.data, data]);
      }
      if (propertyName)
        keyValues.push([E.propertyName, propertyName]);
    }
  }
});

// mcp/node_modules/ajv/dist/compile/validate/boolSchema.js
var require_boolSchema = __commonJS({
  "mcp/node_modules/ajv/dist/compile/validate/boolSchema.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.boolOrEmptySchema = exports.topBoolOrEmptySchema = void 0;
    var errors_1 = require_errors();
    var codegen_1 = require_codegen();
    var names_1 = require_names();
    var boolError = {
      message: "boolean schema is false"
    };
    function topBoolOrEmptySchema(it) {
      const { gen, schema, validateName } = it;
      if (schema === false) {
        falseSchemaError(it, false);
      } else if (typeof schema == "object" && schema.$async === true) {
        gen.return(names_1.default.data);
      } else {
        gen.assign((0, codegen_1._)`${validateName}.errors`, null);
        gen.return(true);
      }
    }
    exports.topBoolOrEmptySchema = topBoolOrEmptySchema;
    function boolOrEmptySchema(it, valid) {
      const { gen, schema } = it;
      if (schema === false) {
        gen.var(valid, false);
        falseSchemaError(it);
      } else {
        gen.var(valid, true);
      }
    }
    exports.boolOrEmptySchema = boolOrEmptySchema;
    function falseSchemaError(it, overrideAllErrors) {
      const { gen, data } = it;
      const cxt = {
        gen,
        keyword: "false schema",
        data,
        schema: false,
        schemaCode: false,
        schemaValue: false,
        params: {},
        it
      };
      (0, errors_1.reportError)(cxt, boolError, void 0, overrideAllErrors);
    }
  }
});

// mcp/node_modules/ajv/dist/compile/rules.js
var require_rules = __commonJS({
  "mcp/node_modules/ajv/dist/compile/rules.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.getRules = exports.isJSONType = void 0;
    var _jsonTypes = ["string", "number", "integer", "boolean", "null", "object", "array"];
    var jsonTypes = new Set(_jsonTypes);
    function isJSONType(x) {
      return typeof x == "string" && jsonTypes.has(x);
    }
    exports.isJSONType = isJSONType;
    function getRules() {
      const groups = {
        number: { type: "number", rules: [] },
        string: { type: "string", rules: [] },
        array: { type: "array", rules: [] },
        object: { type: "object", rules: [] }
      };
      return {
        types: { ...groups, integer: true, boolean: true, null: true },
        rules: [{ rules: [] }, groups.number, groups.string, groups.array, groups.object],
        post: { rules: [] },
        all: {},
        keywords: {}
      };
    }
    exports.getRules = getRules;
  }
});

// mcp/node_modules/ajv/dist/compile/validate/applicability.js
var require_applicability = __commonJS({
  "mcp/node_modules/ajv/dist/compile/validate/applicability.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.shouldUseRule = exports.shouldUseGroup = exports.schemaHasRulesForType = void 0;
    function schemaHasRulesForType({ schema, self }, type) {
      const group = self.RULES.types[type];
      return group && group !== true && shouldUseGroup(schema, group);
    }
    exports.schemaHasRulesForType = schemaHasRulesForType;
    function shouldUseGroup(schema, group) {
      return group.rules.some((rule) => shouldUseRule(schema, rule));
    }
    exports.shouldUseGroup = shouldUseGroup;
    function shouldUseRule(schema, rule) {
      var _a3;
      return schema[rule.keyword] !== void 0 || ((_a3 = rule.definition.implements) === null || _a3 === void 0 ? void 0 : _a3.some((kwd) => schema[kwd] !== void 0));
    }
    exports.shouldUseRule = shouldUseRule;
  }
});

// mcp/node_modules/ajv/dist/compile/validate/dataType.js
var require_dataType = __commonJS({
  "mcp/node_modules/ajv/dist/compile/validate/dataType.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.reportTypeError = exports.checkDataTypes = exports.checkDataType = exports.coerceAndCheckDataType = exports.getJSONTypes = exports.getSchemaTypes = exports.DataType = void 0;
    var rules_1 = require_rules();
    var applicability_1 = require_applicability();
    var errors_1 = require_errors();
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var DataType;
    (function(DataType2) {
      DataType2[DataType2["Correct"] = 0] = "Correct";
      DataType2[DataType2["Wrong"] = 1] = "Wrong";
    })(DataType || (exports.DataType = DataType = {}));
    function getSchemaTypes(schema) {
      const types2 = getJSONTypes(schema.type);
      const hasNull = types2.includes("null");
      if (hasNull) {
        if (schema.nullable === false)
          throw new Error("type: null contradicts nullable: false");
      } else {
        if (!types2.length && schema.nullable !== void 0) {
          throw new Error('"nullable" cannot be used without "type"');
        }
        if (schema.nullable === true)
          types2.push("null");
      }
      return types2;
    }
    exports.getSchemaTypes = getSchemaTypes;
    function getJSONTypes(ts) {
      const types2 = Array.isArray(ts) ? ts : ts ? [ts] : [];
      if (types2.every(rules_1.isJSONType))
        return types2;
      throw new Error("type must be JSONType or JSONType[]: " + types2.join(","));
    }
    exports.getJSONTypes = getJSONTypes;
    function coerceAndCheckDataType(it, types2) {
      const { gen, data, opts } = it;
      const coerceTo = coerceToTypes(types2, opts.coerceTypes);
      const checkTypes = types2.length > 0 && !(coerceTo.length === 0 && types2.length === 1 && (0, applicability_1.schemaHasRulesForType)(it, types2[0]));
      if (checkTypes) {
        const wrongType = checkDataTypes(types2, data, opts.strictNumbers, DataType.Wrong);
        gen.if(wrongType, () => {
          if (coerceTo.length)
            coerceData(it, types2, coerceTo);
          else
            reportTypeError(it);
        });
      }
      return checkTypes;
    }
    exports.coerceAndCheckDataType = coerceAndCheckDataType;
    var COERCIBLE = /* @__PURE__ */ new Set(["string", "number", "integer", "boolean", "null"]);
    function coerceToTypes(types2, coerceTypes) {
      return coerceTypes ? types2.filter((t) => COERCIBLE.has(t) || coerceTypes === "array" && t === "array") : [];
    }
    function coerceData(it, types2, coerceTo) {
      const { gen, data, opts } = it;
      const dataType = gen.let("dataType", (0, codegen_1._)`typeof ${data}`);
      const coerced = gen.let("coerced", (0, codegen_1._)`undefined`);
      if (opts.coerceTypes === "array") {
        gen.if((0, codegen_1._)`${dataType} == 'object' && Array.isArray(${data}) && ${data}.length == 1`, () => gen.assign(data, (0, codegen_1._)`${data}[0]`).assign(dataType, (0, codegen_1._)`typeof ${data}`).if(checkDataTypes(types2, data, opts.strictNumbers), () => gen.assign(coerced, data)));
      }
      gen.if((0, codegen_1._)`${coerced} !== undefined`);
      for (const t of coerceTo) {
        if (COERCIBLE.has(t) || t === "array" && opts.coerceTypes === "array") {
          coerceSpecificType(t);
        }
      }
      gen.else();
      reportTypeError(it);
      gen.endIf();
      gen.if((0, codegen_1._)`${coerced} !== undefined`, () => {
        gen.assign(data, coerced);
        assignParentData(it, coerced);
      });
      function coerceSpecificType(t) {
        switch (t) {
          case "string":
            gen.elseIf((0, codegen_1._)`${dataType} == "number" || ${dataType} == "boolean"`).assign(coerced, (0, codegen_1._)`"" + ${data}`).elseIf((0, codegen_1._)`${data} === null`).assign(coerced, (0, codegen_1._)`""`);
            return;
          case "number":
            gen.elseIf((0, codegen_1._)`${dataType} == "boolean" || ${data} === null
              || (${dataType} == "string" && ${data} && ${data} == +${data})`).assign(coerced, (0, codegen_1._)`+${data}`);
            return;
          case "integer":
            gen.elseIf((0, codegen_1._)`${dataType} === "boolean" || ${data} === null
              || (${dataType} === "string" && ${data} && ${data} == +${data} && !(${data} % 1))`).assign(coerced, (0, codegen_1._)`+${data}`);
            return;
          case "boolean":
            gen.elseIf((0, codegen_1._)`${data} === "false" || ${data} === 0 || ${data} === null`).assign(coerced, false).elseIf((0, codegen_1._)`${data} === "true" || ${data} === 1`).assign(coerced, true);
            return;
          case "null":
            gen.elseIf((0, codegen_1._)`${data} === "" || ${data} === 0 || ${data} === false`);
            gen.assign(coerced, null);
            return;
          case "array":
            gen.elseIf((0, codegen_1._)`${dataType} === "string" || ${dataType} === "number"
              || ${dataType} === "boolean" || ${data} === null`).assign(coerced, (0, codegen_1._)`[${data}]`);
        }
      }
    }
    function assignParentData({ gen, parentData, parentDataProperty }, expr) {
      gen.if((0, codegen_1._)`${parentData} !== undefined`, () => gen.assign((0, codegen_1._)`${parentData}[${parentDataProperty}]`, expr));
    }
    function checkDataType(dataType, data, strictNums, correct = DataType.Correct) {
      const EQ = correct === DataType.Correct ? codegen_1.operators.EQ : codegen_1.operators.NEQ;
      let cond;
      switch (dataType) {
        case "null":
          return (0, codegen_1._)`${data} ${EQ} null`;
        case "array":
          cond = (0, codegen_1._)`Array.isArray(${data})`;
          break;
        case "object":
          cond = (0, codegen_1._)`${data} && typeof ${data} == "object" && !Array.isArray(${data})`;
          break;
        case "integer":
          cond = numCond((0, codegen_1._)`!(${data} % 1) && !isNaN(${data})`);
          break;
        case "number":
          cond = numCond();
          break;
        default:
          return (0, codegen_1._)`typeof ${data} ${EQ} ${dataType}`;
      }
      return correct === DataType.Correct ? cond : (0, codegen_1.not)(cond);
      function numCond(_cond = codegen_1.nil) {
        return (0, codegen_1.and)((0, codegen_1._)`typeof ${data} == "number"`, _cond, strictNums ? (0, codegen_1._)`isFinite(${data})` : codegen_1.nil);
      }
    }
    exports.checkDataType = checkDataType;
    function checkDataTypes(dataTypes, data, strictNums, correct) {
      if (dataTypes.length === 1) {
        return checkDataType(dataTypes[0], data, strictNums, correct);
      }
      let cond;
      const types2 = (0, util_1.toHash)(dataTypes);
      if (types2.array && types2.object) {
        const notObj = (0, codegen_1._)`typeof ${data} != "object"`;
        cond = types2.null ? notObj : (0, codegen_1._)`!${data} || ${notObj}`;
        delete types2.null;
        delete types2.array;
        delete types2.object;
      } else {
        cond = codegen_1.nil;
      }
      if (types2.number)
        delete types2.integer;
      for (const t in types2)
        cond = (0, codegen_1.and)(cond, checkDataType(t, data, strictNums, correct));
      return cond;
    }
    exports.checkDataTypes = checkDataTypes;
    var typeError = {
      message: ({ schema }) => `must be ${schema}`,
      params: ({ schema, schemaValue }) => typeof schema == "string" ? (0, codegen_1._)`{type: ${schema}}` : (0, codegen_1._)`{type: ${schemaValue}}`
    };
    function reportTypeError(it) {
      const cxt = getTypeErrorContext(it);
      (0, errors_1.reportError)(cxt, typeError);
    }
    exports.reportTypeError = reportTypeError;
    function getTypeErrorContext(it) {
      const { gen, data, schema } = it;
      const schemaCode = (0, util_1.schemaRefOrVal)(it, schema, "type");
      return {
        gen,
        keyword: "type",
        data,
        schema: schema.type,
        schemaCode,
        schemaValue: schemaCode,
        parentSchema: schema,
        params: {},
        it
      };
    }
  }
});

// mcp/node_modules/ajv/dist/compile/validate/defaults.js
var require_defaults = __commonJS({
  "mcp/node_modules/ajv/dist/compile/validate/defaults.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.assignDefaults = void 0;
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    function assignDefaults(it, ty) {
      const { properties, items } = it.schema;
      if (ty === "object" && properties) {
        for (const key in properties) {
          assignDefault(it, key, properties[key].default);
        }
      } else if (ty === "array" && Array.isArray(items)) {
        items.forEach((sch, i) => assignDefault(it, i, sch.default));
      }
    }
    exports.assignDefaults = assignDefaults;
    function assignDefault(it, prop, defaultValue) {
      const { gen, compositeRule, data, opts } = it;
      if (defaultValue === void 0)
        return;
      const childData = (0, codegen_1._)`${data}${(0, codegen_1.getProperty)(prop)}`;
      if (compositeRule) {
        (0, util_1.checkStrictMode)(it, `default is ignored for: ${childData}`);
        return;
      }
      let condition = (0, codegen_1._)`${childData} === undefined`;
      if (opts.useDefaults === "empty") {
        condition = (0, codegen_1._)`${condition} || ${childData} === null || ${childData} === ""`;
      }
      gen.if(condition, (0, codegen_1._)`${childData} = ${(0, codegen_1.stringify)(defaultValue)}`);
    }
  }
});

// mcp/node_modules/ajv/dist/vocabularies/code.js
var require_code2 = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/code.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.validateUnion = exports.validateArray = exports.usePattern = exports.callValidateCode = exports.schemaProperties = exports.allSchemaProperties = exports.noPropertyInData = exports.propertyInData = exports.isOwnProperty = exports.hasPropFunc = exports.reportMissingProp = exports.checkMissingProp = exports.checkReportMissingProp = void 0;
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var names_1 = require_names();
    var util_2 = require_util();
    function checkReportMissingProp(cxt, prop) {
      const { gen, data, it } = cxt;
      gen.if(noPropertyInData(gen, data, prop, it.opts.ownProperties), () => {
        cxt.setParams({ missingProperty: (0, codegen_1._)`${prop}` }, true);
        cxt.error();
      });
    }
    exports.checkReportMissingProp = checkReportMissingProp;
    function checkMissingProp({ gen, data, it: { opts } }, properties, missing) {
      return (0, codegen_1.or)(...properties.map((prop) => (0, codegen_1.and)(noPropertyInData(gen, data, prop, opts.ownProperties), (0, codegen_1._)`${missing} = ${prop}`)));
    }
    exports.checkMissingProp = checkMissingProp;
    function reportMissingProp(cxt, missing) {
      cxt.setParams({ missingProperty: missing }, true);
      cxt.error();
    }
    exports.reportMissingProp = reportMissingProp;
    function hasPropFunc(gen) {
      return gen.scopeValue("func", {
        // eslint-disable-next-line @typescript-eslint/unbound-method
        ref: Object.prototype.hasOwnProperty,
        code: (0, codegen_1._)`Object.prototype.hasOwnProperty`
      });
    }
    exports.hasPropFunc = hasPropFunc;
    function isOwnProperty(gen, data, property) {
      return (0, codegen_1._)`${hasPropFunc(gen)}.call(${data}, ${property})`;
    }
    exports.isOwnProperty = isOwnProperty;
    function propertyInData(gen, data, property, ownProperties) {
      const cond = (0, codegen_1._)`${data}${(0, codegen_1.getProperty)(property)} !== undefined`;
      return ownProperties ? (0, codegen_1._)`${cond} && ${isOwnProperty(gen, data, property)}` : cond;
    }
    exports.propertyInData = propertyInData;
    function noPropertyInData(gen, data, property, ownProperties) {
      const cond = (0, codegen_1._)`${data}${(0, codegen_1.getProperty)(property)} === undefined`;
      return ownProperties ? (0, codegen_1.or)(cond, (0, codegen_1.not)(isOwnProperty(gen, data, property))) : cond;
    }
    exports.noPropertyInData = noPropertyInData;
    function allSchemaProperties(schemaMap) {
      return schemaMap ? Object.keys(schemaMap).filter((p) => p !== "__proto__") : [];
    }
    exports.allSchemaProperties = allSchemaProperties;
    function schemaProperties(it, schemaMap) {
      return allSchemaProperties(schemaMap).filter((p) => !(0, util_1.alwaysValidSchema)(it, schemaMap[p]));
    }
    exports.schemaProperties = schemaProperties;
    function callValidateCode({ schemaCode, data, it: { gen, topSchemaRef, schemaPath, errorPath }, it }, func, context, passSchema) {
      const dataAndSchema = passSchema ? (0, codegen_1._)`${schemaCode}, ${data}, ${topSchemaRef}${schemaPath}` : data;
      const valCxt = [
        [names_1.default.instancePath, (0, codegen_1.strConcat)(names_1.default.instancePath, errorPath)],
        [names_1.default.parentData, it.parentData],
        [names_1.default.parentDataProperty, it.parentDataProperty],
        [names_1.default.rootData, names_1.default.rootData]
      ];
      if (it.opts.dynamicRef)
        valCxt.push([names_1.default.dynamicAnchors, names_1.default.dynamicAnchors]);
      const args = (0, codegen_1._)`${dataAndSchema}, ${gen.object(...valCxt)}`;
      return context !== codegen_1.nil ? (0, codegen_1._)`${func}.call(${context}, ${args})` : (0, codegen_1._)`${func}(${args})`;
    }
    exports.callValidateCode = callValidateCode;
    var newRegExp = (0, codegen_1._)`new RegExp`;
    function usePattern({ gen, it: { opts } }, pattern) {
      const u = opts.unicodeRegExp ? "u" : "";
      const { regExp } = opts.code;
      const rx = regExp(pattern, u);
      return gen.scopeValue("pattern", {
        key: rx.toString(),
        ref: rx,
        code: (0, codegen_1._)`${regExp.code === "new RegExp" ? newRegExp : (0, util_2.useFunc)(gen, regExp)}(${pattern}, ${u})`
      });
    }
    exports.usePattern = usePattern;
    function validateArray(cxt) {
      const { gen, data, keyword, it } = cxt;
      const valid = gen.name("valid");
      if (it.allErrors) {
        const validArr = gen.let("valid", true);
        validateItems(() => gen.assign(validArr, false));
        return validArr;
      }
      gen.var(valid, true);
      validateItems(() => gen.break());
      return valid;
      function validateItems(notValid) {
        const len = gen.const("len", (0, codegen_1._)`${data}.length`);
        gen.forRange("i", 0, len, (i) => {
          cxt.subschema({
            keyword,
            dataProp: i,
            dataPropType: util_1.Type.Num
          }, valid);
          gen.if((0, codegen_1.not)(valid), notValid);
        });
      }
    }
    exports.validateArray = validateArray;
    function validateUnion(cxt) {
      const { gen, schema, keyword, it } = cxt;
      if (!Array.isArray(schema))
        throw new Error("ajv implementation error");
      const alwaysValid = schema.some((sch) => (0, util_1.alwaysValidSchema)(it, sch));
      if (alwaysValid && !it.opts.unevaluated)
        return;
      const valid = gen.let("valid", false);
      const schValid = gen.name("_valid");
      gen.block(() => schema.forEach((_sch, i) => {
        const schCxt = cxt.subschema({
          keyword,
          schemaProp: i,
          compositeRule: true
        }, schValid);
        gen.assign(valid, (0, codegen_1._)`${valid} || ${schValid}`);
        const merged = cxt.mergeValidEvaluated(schCxt, schValid);
        if (!merged)
          gen.if((0, codegen_1.not)(valid));
      }));
      cxt.result(valid, () => cxt.reset(), () => cxt.error(true));
    }
    exports.validateUnion = validateUnion;
  }
});

// mcp/node_modules/ajv/dist/compile/validate/keyword.js
var require_keyword = __commonJS({
  "mcp/node_modules/ajv/dist/compile/validate/keyword.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.validateKeywordUsage = exports.validSchemaType = exports.funcKeywordCode = exports.macroKeywordCode = void 0;
    var codegen_1 = require_codegen();
    var names_1 = require_names();
    var code_1 = require_code2();
    var errors_1 = require_errors();
    function macroKeywordCode(cxt, def) {
      const { gen, keyword, schema, parentSchema, it } = cxt;
      const macroSchema = def.macro.call(it.self, schema, parentSchema, it);
      const schemaRef = useKeyword(gen, keyword, macroSchema);
      if (it.opts.validateSchema !== false)
        it.self.validateSchema(macroSchema, true);
      const valid = gen.name("valid");
      cxt.subschema({
        schema: macroSchema,
        schemaPath: codegen_1.nil,
        errSchemaPath: `${it.errSchemaPath}/${keyword}`,
        topSchemaRef: schemaRef,
        compositeRule: true
      }, valid);
      cxt.pass(valid, () => cxt.error(true));
    }
    exports.macroKeywordCode = macroKeywordCode;
    function funcKeywordCode(cxt, def) {
      var _a3;
      const { gen, keyword, schema, parentSchema, $data, it } = cxt;
      checkAsyncKeyword(it, def);
      const validate = !$data && def.compile ? def.compile.call(it.self, schema, parentSchema, it) : def.validate;
      const validateRef = useKeyword(gen, keyword, validate);
      const valid = gen.let("valid");
      cxt.block$data(valid, validateKeyword);
      cxt.ok((_a3 = def.valid) !== null && _a3 !== void 0 ? _a3 : valid);
      function validateKeyword() {
        if (def.errors === false) {
          assignValid();
          if (def.modifying)
            modifyData(cxt);
          reportErrs(() => cxt.error());
        } else {
          const ruleErrs = def.async ? validateAsync() : validateSync();
          if (def.modifying)
            modifyData(cxt);
          reportErrs(() => addErrs(cxt, ruleErrs));
        }
      }
      function validateAsync() {
        const ruleErrs = gen.let("ruleErrs", null);
        gen.try(() => assignValid((0, codegen_1._)`await `), (e) => gen.assign(valid, false).if((0, codegen_1._)`${e} instanceof ${it.ValidationError}`, () => gen.assign(ruleErrs, (0, codegen_1._)`${e}.errors`), () => gen.throw(e)));
        return ruleErrs;
      }
      function validateSync() {
        const validateErrs = (0, codegen_1._)`${validateRef}.errors`;
        gen.assign(validateErrs, null);
        assignValid(codegen_1.nil);
        return validateErrs;
      }
      function assignValid(_await = def.async ? (0, codegen_1._)`await ` : codegen_1.nil) {
        const passCxt = it.opts.passContext ? names_1.default.this : names_1.default.self;
        const passSchema = !("compile" in def && !$data || def.schema === false);
        gen.assign(valid, (0, codegen_1._)`${_await}${(0, code_1.callValidateCode)(cxt, validateRef, passCxt, passSchema)}`, def.modifying);
      }
      function reportErrs(errors) {
        var _a4;
        gen.if((0, codegen_1.not)((_a4 = def.valid) !== null && _a4 !== void 0 ? _a4 : valid), errors);
      }
    }
    exports.funcKeywordCode = funcKeywordCode;
    function modifyData(cxt) {
      const { gen, data, it } = cxt;
      gen.if(it.parentData, () => gen.assign(data, (0, codegen_1._)`${it.parentData}[${it.parentDataProperty}]`));
    }
    function addErrs(cxt, errs) {
      const { gen } = cxt;
      gen.if((0, codegen_1._)`Array.isArray(${errs})`, () => {
        gen.assign(names_1.default.vErrors, (0, codegen_1._)`${names_1.default.vErrors} === null ? ${errs} : ${names_1.default.vErrors}.concat(${errs})`).assign(names_1.default.errors, (0, codegen_1._)`${names_1.default.vErrors}.length`);
        (0, errors_1.extendErrors)(cxt);
      }, () => cxt.error());
    }
    function checkAsyncKeyword({ schemaEnv }, def) {
      if (def.async && !schemaEnv.$async)
        throw new Error("async keyword in sync schema");
    }
    function useKeyword(gen, keyword, result) {
      if (result === void 0)
        throw new Error(`keyword "${keyword}" failed to compile`);
      return gen.scopeValue("keyword", typeof result == "function" ? { ref: result } : { ref: result, code: (0, codegen_1.stringify)(result) });
    }
    function validSchemaType(schema, schemaType, allowUndefined = false) {
      return !schemaType.length || schemaType.some((st) => st === "array" ? Array.isArray(schema) : st === "object" ? schema && typeof schema == "object" && !Array.isArray(schema) : typeof schema == st || allowUndefined && typeof schema == "undefined");
    }
    exports.validSchemaType = validSchemaType;
    function validateKeywordUsage({ schema, opts, self, errSchemaPath }, def, keyword) {
      if (Array.isArray(def.keyword) ? !def.keyword.includes(keyword) : def.keyword !== keyword) {
        throw new Error("ajv implementation error");
      }
      const deps = def.dependencies;
      if (deps === null || deps === void 0 ? void 0 : deps.some((kwd) => !Object.prototype.hasOwnProperty.call(schema, kwd))) {
        throw new Error(`parent schema must have dependencies of ${keyword}: ${deps.join(",")}`);
      }
      if (def.validateSchema) {
        const valid = def.validateSchema(schema[keyword]);
        if (!valid) {
          const msg = `keyword "${keyword}" value is invalid at path "${errSchemaPath}": ` + self.errorsText(def.validateSchema.errors);
          if (opts.validateSchema === "log")
            self.logger.error(msg);
          else
            throw new Error(msg);
        }
      }
    }
    exports.validateKeywordUsage = validateKeywordUsage;
  }
});

// mcp/node_modules/ajv/dist/compile/validate/subschema.js
var require_subschema = __commonJS({
  "mcp/node_modules/ajv/dist/compile/validate/subschema.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.extendSubschemaMode = exports.extendSubschemaData = exports.getSubschema = void 0;
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    function getSubschema(it, { keyword, schemaProp, schema, schemaPath, errSchemaPath, topSchemaRef }) {
      if (keyword !== void 0 && schema !== void 0) {
        throw new Error('both "keyword" and "schema" passed, only one allowed');
      }
      if (keyword !== void 0) {
        const sch = it.schema[keyword];
        return schemaProp === void 0 ? {
          schema: sch,
          schemaPath: (0, codegen_1._)`${it.schemaPath}${(0, codegen_1.getProperty)(keyword)}`,
          errSchemaPath: `${it.errSchemaPath}/${keyword}`
        } : {
          schema: sch[schemaProp],
          schemaPath: (0, codegen_1._)`${it.schemaPath}${(0, codegen_1.getProperty)(keyword)}${(0, codegen_1.getProperty)(schemaProp)}`,
          errSchemaPath: `${it.errSchemaPath}/${keyword}/${(0, util_1.escapeFragment)(schemaProp)}`
        };
      }
      if (schema !== void 0) {
        if (schemaPath === void 0 || errSchemaPath === void 0 || topSchemaRef === void 0) {
          throw new Error('"schemaPath", "errSchemaPath" and "topSchemaRef" are required with "schema"');
        }
        return {
          schema,
          schemaPath,
          topSchemaRef,
          errSchemaPath
        };
      }
      throw new Error('either "keyword" or "schema" must be passed');
    }
    exports.getSubschema = getSubschema;
    function extendSubschemaData(subschema, it, { dataProp, dataPropType: dpType, data, dataTypes, propertyName }) {
      if (data !== void 0 && dataProp !== void 0) {
        throw new Error('both "data" and "dataProp" passed, only one allowed');
      }
      const { gen } = it;
      if (dataProp !== void 0) {
        const { errorPath, dataPathArr, opts } = it;
        const nextData = gen.let("data", (0, codegen_1._)`${it.data}${(0, codegen_1.getProperty)(dataProp)}`, true);
        dataContextProps(nextData);
        subschema.errorPath = (0, codegen_1.str)`${errorPath}${(0, util_1.getErrorPath)(dataProp, dpType, opts.jsPropertySyntax)}`;
        subschema.parentDataProperty = (0, codegen_1._)`${dataProp}`;
        subschema.dataPathArr = [...dataPathArr, subschema.parentDataProperty];
      }
      if (data !== void 0) {
        const nextData = data instanceof codegen_1.Name ? data : gen.let("data", data, true);
        dataContextProps(nextData);
        if (propertyName !== void 0)
          subschema.propertyName = propertyName;
      }
      if (dataTypes)
        subschema.dataTypes = dataTypes;
      function dataContextProps(_nextData) {
        subschema.data = _nextData;
        subschema.dataLevel = it.dataLevel + 1;
        subschema.dataTypes = [];
        it.definedProperties = /* @__PURE__ */ new Set();
        subschema.parentData = it.data;
        subschema.dataNames = [...it.dataNames, _nextData];
      }
    }
    exports.extendSubschemaData = extendSubschemaData;
    function extendSubschemaMode(subschema, { jtdDiscriminator, jtdMetadata, compositeRule, createErrors, allErrors }) {
      if (compositeRule !== void 0)
        subschema.compositeRule = compositeRule;
      if (createErrors !== void 0)
        subschema.createErrors = createErrors;
      if (allErrors !== void 0)
        subschema.allErrors = allErrors;
      subschema.jtdDiscriminator = jtdDiscriminator;
      subschema.jtdMetadata = jtdMetadata;
    }
    exports.extendSubschemaMode = extendSubschemaMode;
  }
});

// mcp/node_modules/fast-deep-equal/index.js
var require_fast_deep_equal = __commonJS({
  "mcp/node_modules/fast-deep-equal/index.js"(exports, module) {
    "use strict";
    module.exports = function equal(a, b) {
      if (a === b) return true;
      if (a && b && typeof a == "object" && typeof b == "object") {
        if (a.constructor !== b.constructor) return false;
        var length, i, keys;
        if (Array.isArray(a)) {
          length = a.length;
          if (length != b.length) return false;
          for (i = length; i-- !== 0; )
            if (!equal(a[i], b[i])) return false;
          return true;
        }
        if (a.constructor === RegExp) return a.source === b.source && a.flags === b.flags;
        if (a.valueOf !== Object.prototype.valueOf) return a.valueOf() === b.valueOf();
        if (a.toString !== Object.prototype.toString) return a.toString() === b.toString();
        keys = Object.keys(a);
        length = keys.length;
        if (length !== Object.keys(b).length) return false;
        for (i = length; i-- !== 0; )
          if (!Object.prototype.hasOwnProperty.call(b, keys[i])) return false;
        for (i = length; i-- !== 0; ) {
          var key = keys[i];
          if (!equal(a[key], b[key])) return false;
        }
        return true;
      }
      return a !== a && b !== b;
    };
  }
});

// mcp/node_modules/json-schema-traverse/index.js
var require_json_schema_traverse = __commonJS({
  "mcp/node_modules/json-schema-traverse/index.js"(exports, module) {
    "use strict";
    var traverse = module.exports = function(schema, opts, cb) {
      if (typeof opts == "function") {
        cb = opts;
        opts = {};
      }
      cb = opts.cb || cb;
      var pre = typeof cb == "function" ? cb : cb.pre || function() {
      };
      var post = cb.post || function() {
      };
      _traverse(opts, pre, post, schema, "", schema);
    };
    traverse.keywords = {
      additionalItems: true,
      items: true,
      contains: true,
      additionalProperties: true,
      propertyNames: true,
      not: true,
      if: true,
      then: true,
      else: true
    };
    traverse.arrayKeywords = {
      items: true,
      allOf: true,
      anyOf: true,
      oneOf: true
    };
    traverse.propsKeywords = {
      $defs: true,
      definitions: true,
      properties: true,
      patternProperties: true,
      dependencies: true
    };
    traverse.skipKeywords = {
      default: true,
      enum: true,
      const: true,
      required: true,
      maximum: true,
      minimum: true,
      exclusiveMaximum: true,
      exclusiveMinimum: true,
      multipleOf: true,
      maxLength: true,
      minLength: true,
      pattern: true,
      format: true,
      maxItems: true,
      minItems: true,
      uniqueItems: true,
      maxProperties: true,
      minProperties: true
    };
    function _traverse(opts, pre, post, schema, jsonPtr, rootSchema, parentJsonPtr, parentKeyword, parentSchema, keyIndex) {
      if (schema && typeof schema == "object" && !Array.isArray(schema)) {
        pre(schema, jsonPtr, rootSchema, parentJsonPtr, parentKeyword, parentSchema, keyIndex);
        for (var key in schema) {
          var sch = schema[key];
          if (Array.isArray(sch)) {
            if (key in traverse.arrayKeywords) {
              for (var i = 0; i < sch.length; i++)
                _traverse(opts, pre, post, sch[i], jsonPtr + "/" + key + "/" + i, rootSchema, jsonPtr, key, schema, i);
            }
          } else if (key in traverse.propsKeywords) {
            if (sch && typeof sch == "object") {
              for (var prop in sch)
                _traverse(opts, pre, post, sch[prop], jsonPtr + "/" + key + "/" + escapeJsonPtr(prop), rootSchema, jsonPtr, key, schema, prop);
            }
          } else if (key in traverse.keywords || opts.allKeys && !(key in traverse.skipKeywords)) {
            _traverse(opts, pre, post, sch, jsonPtr + "/" + key, rootSchema, jsonPtr, key, schema);
          }
        }
        post(schema, jsonPtr, rootSchema, parentJsonPtr, parentKeyword, parentSchema, keyIndex);
      }
    }
    function escapeJsonPtr(str) {
      return str.replace(/~/g, "~0").replace(/\//g, "~1");
    }
  }
});

// mcp/node_modules/ajv/dist/compile/resolve.js
var require_resolve = __commonJS({
  "mcp/node_modules/ajv/dist/compile/resolve.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.getSchemaRefs = exports.resolveUrl = exports.normalizeId = exports._getFullPath = exports.getFullPath = exports.inlineRef = void 0;
    var util_1 = require_util();
    var equal = require_fast_deep_equal();
    var traverse = require_json_schema_traverse();
    var SIMPLE_INLINED = /* @__PURE__ */ new Set([
      "type",
      "format",
      "pattern",
      "maxLength",
      "minLength",
      "maxProperties",
      "minProperties",
      "maxItems",
      "minItems",
      "maximum",
      "minimum",
      "uniqueItems",
      "multipleOf",
      "required",
      "enum",
      "const"
    ]);
    function inlineRef(schema, limit = true) {
      if (typeof schema == "boolean")
        return true;
      if (limit === true)
        return !hasRef(schema);
      if (!limit)
        return false;
      return countKeys(schema) <= limit;
    }
    exports.inlineRef = inlineRef;
    var REF_KEYWORDS = /* @__PURE__ */ new Set([
      "$ref",
      "$recursiveRef",
      "$recursiveAnchor",
      "$dynamicRef",
      "$dynamicAnchor"
    ]);
    function hasRef(schema) {
      for (const key in schema) {
        if (REF_KEYWORDS.has(key))
          return true;
        const sch = schema[key];
        if (Array.isArray(sch) && sch.some(hasRef))
          return true;
        if (typeof sch == "object" && hasRef(sch))
          return true;
      }
      return false;
    }
    function countKeys(schema) {
      let count = 0;
      for (const key in schema) {
        if (key === "$ref")
          return Infinity;
        count++;
        if (SIMPLE_INLINED.has(key))
          continue;
        if (typeof schema[key] == "object") {
          (0, util_1.eachItem)(schema[key], (sch) => count += countKeys(sch));
        }
        if (count === Infinity)
          return Infinity;
      }
      return count;
    }
    function getFullPath(resolver, id = "", normalize) {
      if (normalize !== false)
        id = normalizeId(id);
      const p = resolver.parse(id);
      return _getFullPath(resolver, p);
    }
    exports.getFullPath = getFullPath;
    function _getFullPath(resolver, p) {
      const serialized = resolver.serialize(p);
      return serialized.split("#")[0] + "#";
    }
    exports._getFullPath = _getFullPath;
    var TRAILING_SLASH_HASH = /#\/?$/;
    function normalizeId(id) {
      return id ? id.replace(TRAILING_SLASH_HASH, "") : "";
    }
    exports.normalizeId = normalizeId;
    function resolveUrl(resolver, baseId, id) {
      id = normalizeId(id);
      return resolver.resolve(baseId, id);
    }
    exports.resolveUrl = resolveUrl;
    var ANCHOR = /^[a-z_][-a-z0-9._]*$/i;
    function getSchemaRefs(schema, baseId) {
      if (typeof schema == "boolean")
        return {};
      const { schemaId, uriResolver } = this.opts;
      const schId = normalizeId(schema[schemaId] || baseId);
      const baseIds = { "": schId };
      const pathPrefix = getFullPath(uriResolver, schId, false);
      const localRefs = {};
      const schemaRefs = /* @__PURE__ */ new Set();
      traverse(schema, { allKeys: true }, (sch, jsonPtr, _, parentJsonPtr) => {
        if (parentJsonPtr === void 0)
          return;
        const fullPath = pathPrefix + jsonPtr;
        let innerBaseId = baseIds[parentJsonPtr];
        if (typeof sch[schemaId] == "string")
          innerBaseId = addRef.call(this, sch[schemaId]);
        addAnchor.call(this, sch.$anchor);
        addAnchor.call(this, sch.$dynamicAnchor);
        baseIds[jsonPtr] = innerBaseId;
        function addRef(ref) {
          const _resolve = this.opts.uriResolver.resolve;
          ref = normalizeId(innerBaseId ? _resolve(innerBaseId, ref) : ref);
          if (schemaRefs.has(ref))
            throw ambiguos(ref);
          schemaRefs.add(ref);
          let schOrRef = this.refs[ref];
          if (typeof schOrRef == "string")
            schOrRef = this.refs[schOrRef];
          if (typeof schOrRef == "object") {
            checkAmbiguosRef(sch, schOrRef.schema, ref);
          } else if (ref !== normalizeId(fullPath)) {
            if (ref[0] === "#") {
              checkAmbiguosRef(sch, localRefs[ref], ref);
              localRefs[ref] = sch;
            } else {
              this.refs[ref] = fullPath;
            }
          }
          return ref;
        }
        function addAnchor(anchor) {
          if (typeof anchor == "string") {
            if (!ANCHOR.test(anchor))
              throw new Error(`invalid anchor "${anchor}"`);
            addRef.call(this, `#${anchor}`);
          }
        }
      });
      return localRefs;
      function checkAmbiguosRef(sch1, sch2, ref) {
        if (sch2 !== void 0 && !equal(sch1, sch2))
          throw ambiguos(ref);
      }
      function ambiguos(ref) {
        return new Error(`reference "${ref}" resolves to more than one schema`);
      }
    }
    exports.getSchemaRefs = getSchemaRefs;
  }
});

// mcp/node_modules/ajv/dist/compile/validate/index.js
var require_validate = __commonJS({
  "mcp/node_modules/ajv/dist/compile/validate/index.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.getData = exports.KeywordCxt = exports.validateFunctionCode = void 0;
    var boolSchema_1 = require_boolSchema();
    var dataType_1 = require_dataType();
    var applicability_1 = require_applicability();
    var dataType_2 = require_dataType();
    var defaults_1 = require_defaults();
    var keyword_1 = require_keyword();
    var subschema_1 = require_subschema();
    var codegen_1 = require_codegen();
    var names_1 = require_names();
    var resolve_1 = require_resolve();
    var util_1 = require_util();
    var errors_1 = require_errors();
    function validateFunctionCode(it) {
      if (isSchemaObj(it)) {
        checkKeywords(it);
        if (schemaCxtHasRules(it)) {
          topSchemaObjCode(it);
          return;
        }
      }
      validateFunction(it, () => (0, boolSchema_1.topBoolOrEmptySchema)(it));
    }
    exports.validateFunctionCode = validateFunctionCode;
    function validateFunction({ gen, validateName, schema, schemaEnv, opts }, body) {
      if (opts.code.es5) {
        gen.func(validateName, (0, codegen_1._)`${names_1.default.data}, ${names_1.default.valCxt}`, schemaEnv.$async, () => {
          gen.code((0, codegen_1._)`"use strict"; ${funcSourceUrl(schema, opts)}`);
          destructureValCxtES5(gen, opts);
          gen.code(body);
        });
      } else {
        gen.func(validateName, (0, codegen_1._)`${names_1.default.data}, ${destructureValCxt(opts)}`, schemaEnv.$async, () => gen.code(funcSourceUrl(schema, opts)).code(body));
      }
    }
    function destructureValCxt(opts) {
      return (0, codegen_1._)`{${names_1.default.instancePath}="", ${names_1.default.parentData}, ${names_1.default.parentDataProperty}, ${names_1.default.rootData}=${names_1.default.data}${opts.dynamicRef ? (0, codegen_1._)`, ${names_1.default.dynamicAnchors}={}` : codegen_1.nil}}={}`;
    }
    function destructureValCxtES5(gen, opts) {
      gen.if(names_1.default.valCxt, () => {
        gen.var(names_1.default.instancePath, (0, codegen_1._)`${names_1.default.valCxt}.${names_1.default.instancePath}`);
        gen.var(names_1.default.parentData, (0, codegen_1._)`${names_1.default.valCxt}.${names_1.default.parentData}`);
        gen.var(names_1.default.parentDataProperty, (0, codegen_1._)`${names_1.default.valCxt}.${names_1.default.parentDataProperty}`);
        gen.var(names_1.default.rootData, (0, codegen_1._)`${names_1.default.valCxt}.${names_1.default.rootData}`);
        if (opts.dynamicRef)
          gen.var(names_1.default.dynamicAnchors, (0, codegen_1._)`${names_1.default.valCxt}.${names_1.default.dynamicAnchors}`);
      }, () => {
        gen.var(names_1.default.instancePath, (0, codegen_1._)`""`);
        gen.var(names_1.default.parentData, (0, codegen_1._)`undefined`);
        gen.var(names_1.default.parentDataProperty, (0, codegen_1._)`undefined`);
        gen.var(names_1.default.rootData, names_1.default.data);
        if (opts.dynamicRef)
          gen.var(names_1.default.dynamicAnchors, (0, codegen_1._)`{}`);
      });
    }
    function topSchemaObjCode(it) {
      const { schema, opts, gen } = it;
      validateFunction(it, () => {
        if (opts.$comment && schema.$comment)
          commentKeyword(it);
        checkNoDefault(it);
        gen.let(names_1.default.vErrors, null);
        gen.let(names_1.default.errors, 0);
        if (opts.unevaluated)
          resetEvaluated(it);
        typeAndKeywords(it);
        returnResults(it);
      });
      return;
    }
    function resetEvaluated(it) {
      const { gen, validateName } = it;
      it.evaluated = gen.const("evaluated", (0, codegen_1._)`${validateName}.evaluated`);
      gen.if((0, codegen_1._)`${it.evaluated}.dynamicProps`, () => gen.assign((0, codegen_1._)`${it.evaluated}.props`, (0, codegen_1._)`undefined`));
      gen.if((0, codegen_1._)`${it.evaluated}.dynamicItems`, () => gen.assign((0, codegen_1._)`${it.evaluated}.items`, (0, codegen_1._)`undefined`));
    }
    function funcSourceUrl(schema, opts) {
      const schId = typeof schema == "object" && schema[opts.schemaId];
      return schId && (opts.code.source || opts.code.process) ? (0, codegen_1._)`/*# sourceURL=${schId} */` : codegen_1.nil;
    }
    function subschemaCode(it, valid) {
      if (isSchemaObj(it)) {
        checkKeywords(it);
        if (schemaCxtHasRules(it)) {
          subSchemaObjCode(it, valid);
          return;
        }
      }
      (0, boolSchema_1.boolOrEmptySchema)(it, valid);
    }
    function schemaCxtHasRules({ schema, self }) {
      if (typeof schema == "boolean")
        return !schema;
      for (const key in schema)
        if (self.RULES.all[key])
          return true;
      return false;
    }
    function isSchemaObj(it) {
      return typeof it.schema != "boolean";
    }
    function subSchemaObjCode(it, valid) {
      const { schema, gen, opts } = it;
      if (opts.$comment && schema.$comment)
        commentKeyword(it);
      updateContext(it);
      checkAsyncSchema(it);
      const errsCount = gen.const("_errs", names_1.default.errors);
      typeAndKeywords(it, errsCount);
      gen.var(valid, (0, codegen_1._)`${errsCount} === ${names_1.default.errors}`);
    }
    function checkKeywords(it) {
      (0, util_1.checkUnknownRules)(it);
      checkRefsAndKeywords(it);
    }
    function typeAndKeywords(it, errsCount) {
      if (it.opts.jtd)
        return schemaKeywords(it, [], false, errsCount);
      const types2 = (0, dataType_1.getSchemaTypes)(it.schema);
      const checkedTypes = (0, dataType_1.coerceAndCheckDataType)(it, types2);
      schemaKeywords(it, types2, !checkedTypes, errsCount);
    }
    function checkRefsAndKeywords(it) {
      const { schema, errSchemaPath, opts, self } = it;
      if (schema.$ref && opts.ignoreKeywordsWithRef && (0, util_1.schemaHasRulesButRef)(schema, self.RULES)) {
        self.logger.warn(`$ref: keywords ignored in schema at path "${errSchemaPath}"`);
      }
    }
    function checkNoDefault(it) {
      const { schema, opts } = it;
      if (schema.default !== void 0 && opts.useDefaults && opts.strictSchema) {
        (0, util_1.checkStrictMode)(it, "default is ignored in the schema root");
      }
    }
    function updateContext(it) {
      const schId = it.schema[it.opts.schemaId];
      if (schId)
        it.baseId = (0, resolve_1.resolveUrl)(it.opts.uriResolver, it.baseId, schId);
    }
    function checkAsyncSchema(it) {
      if (it.schema.$async && !it.schemaEnv.$async)
        throw new Error("async schema in sync schema");
    }
    function commentKeyword({ gen, schemaEnv, schema, errSchemaPath, opts }) {
      const msg = schema.$comment;
      if (opts.$comment === true) {
        gen.code((0, codegen_1._)`${names_1.default.self}.logger.log(${msg})`);
      } else if (typeof opts.$comment == "function") {
        const schemaPath = (0, codegen_1.str)`${errSchemaPath}/$comment`;
        const rootName = gen.scopeValue("root", { ref: schemaEnv.root });
        gen.code((0, codegen_1._)`${names_1.default.self}.opts.$comment(${msg}, ${schemaPath}, ${rootName}.schema)`);
      }
    }
    function returnResults(it) {
      const { gen, schemaEnv, validateName, ValidationError, opts } = it;
      if (schemaEnv.$async) {
        gen.if((0, codegen_1._)`${names_1.default.errors} === 0`, () => gen.return(names_1.default.data), () => gen.throw((0, codegen_1._)`new ${ValidationError}(${names_1.default.vErrors})`));
      } else {
        gen.assign((0, codegen_1._)`${validateName}.errors`, names_1.default.vErrors);
        if (opts.unevaluated)
          assignEvaluated(it);
        gen.return((0, codegen_1._)`${names_1.default.errors} === 0`);
      }
    }
    function assignEvaluated({ gen, evaluated, props, items }) {
      if (props instanceof codegen_1.Name)
        gen.assign((0, codegen_1._)`${evaluated}.props`, props);
      if (items instanceof codegen_1.Name)
        gen.assign((0, codegen_1._)`${evaluated}.items`, items);
    }
    function schemaKeywords(it, types2, typeErrors, errsCount) {
      const { gen, schema, data, allErrors, opts, self } = it;
      const { RULES } = self;
      if (schema.$ref && (opts.ignoreKeywordsWithRef || !(0, util_1.schemaHasRulesButRef)(schema, RULES))) {
        gen.block(() => keywordCode(it, "$ref", RULES.all.$ref.definition));
        return;
      }
      if (!opts.jtd)
        checkStrictTypes(it, types2);
      gen.block(() => {
        for (const group of RULES.rules)
          groupKeywords(group);
        groupKeywords(RULES.post);
      });
      function groupKeywords(group) {
        if (!(0, applicability_1.shouldUseGroup)(schema, group))
          return;
        if (group.type) {
          gen.if((0, dataType_2.checkDataType)(group.type, data, opts.strictNumbers));
          iterateKeywords(it, group);
          if (types2.length === 1 && types2[0] === group.type && typeErrors) {
            gen.else();
            (0, dataType_2.reportTypeError)(it);
          }
          gen.endIf();
        } else {
          iterateKeywords(it, group);
        }
        if (!allErrors)
          gen.if((0, codegen_1._)`${names_1.default.errors} === ${errsCount || 0}`);
      }
    }
    function iterateKeywords(it, group) {
      const { gen, schema, opts: { useDefaults } } = it;
      if (useDefaults)
        (0, defaults_1.assignDefaults)(it, group.type);
      gen.block(() => {
        for (const rule of group.rules) {
          if ((0, applicability_1.shouldUseRule)(schema, rule)) {
            keywordCode(it, rule.keyword, rule.definition, group.type);
          }
        }
      });
    }
    function checkStrictTypes(it, types2) {
      if (it.schemaEnv.meta || !it.opts.strictTypes)
        return;
      checkContextTypes(it, types2);
      if (!it.opts.allowUnionTypes)
        checkMultipleTypes(it, types2);
      checkKeywordTypes(it, it.dataTypes);
    }
    function checkContextTypes(it, types2) {
      if (!types2.length)
        return;
      if (!it.dataTypes.length) {
        it.dataTypes = types2;
        return;
      }
      types2.forEach((t) => {
        if (!includesType(it.dataTypes, t)) {
          strictTypesError(it, `type "${t}" not allowed by context "${it.dataTypes.join(",")}"`);
        }
      });
      narrowSchemaTypes(it, types2);
    }
    function checkMultipleTypes(it, ts) {
      if (ts.length > 1 && !(ts.length === 2 && ts.includes("null"))) {
        strictTypesError(it, "use allowUnionTypes to allow union type keyword");
      }
    }
    function checkKeywordTypes(it, ts) {
      const rules = it.self.RULES.all;
      for (const keyword in rules) {
        const rule = rules[keyword];
        if (typeof rule == "object" && (0, applicability_1.shouldUseRule)(it.schema, rule)) {
          const { type } = rule.definition;
          if (type.length && !type.some((t) => hasApplicableType(ts, t))) {
            strictTypesError(it, `missing type "${type.join(",")}" for keyword "${keyword}"`);
          }
        }
      }
    }
    function hasApplicableType(schTs, kwdT) {
      return schTs.includes(kwdT) || kwdT === "number" && schTs.includes("integer");
    }
    function includesType(ts, t) {
      return ts.includes(t) || t === "integer" && ts.includes("number");
    }
    function narrowSchemaTypes(it, withTypes) {
      const ts = [];
      for (const t of it.dataTypes) {
        if (includesType(withTypes, t))
          ts.push(t);
        else if (withTypes.includes("integer") && t === "number")
          ts.push("integer");
      }
      it.dataTypes = ts;
    }
    function strictTypesError(it, msg) {
      const schemaPath = it.schemaEnv.baseId + it.errSchemaPath;
      msg += ` at "${schemaPath}" (strictTypes)`;
      (0, util_1.checkStrictMode)(it, msg, it.opts.strictTypes);
    }
    var KeywordCxt = class {
      constructor(it, def, keyword) {
        (0, keyword_1.validateKeywordUsage)(it, def, keyword);
        this.gen = it.gen;
        this.allErrors = it.allErrors;
        this.keyword = keyword;
        this.data = it.data;
        this.schema = it.schema[keyword];
        this.$data = def.$data && it.opts.$data && this.schema && this.schema.$data;
        this.schemaValue = (0, util_1.schemaRefOrVal)(it, this.schema, keyword, this.$data);
        this.schemaType = def.schemaType;
        this.parentSchema = it.schema;
        this.params = {};
        this.it = it;
        this.def = def;
        if (this.$data) {
          this.schemaCode = it.gen.const("vSchema", getData(this.$data, it));
        } else {
          this.schemaCode = this.schemaValue;
          if (!(0, keyword_1.validSchemaType)(this.schema, def.schemaType, def.allowUndefined)) {
            throw new Error(`${keyword} value must be ${JSON.stringify(def.schemaType)}`);
          }
        }
        if ("code" in def ? def.trackErrors : def.errors !== false) {
          this.errsCount = it.gen.const("_errs", names_1.default.errors);
        }
      }
      result(condition, successAction, failAction) {
        this.failResult((0, codegen_1.not)(condition), successAction, failAction);
      }
      failResult(condition, successAction, failAction) {
        this.gen.if(condition);
        if (failAction)
          failAction();
        else
          this.error();
        if (successAction) {
          this.gen.else();
          successAction();
          if (this.allErrors)
            this.gen.endIf();
        } else {
          if (this.allErrors)
            this.gen.endIf();
          else
            this.gen.else();
        }
      }
      pass(condition, failAction) {
        this.failResult((0, codegen_1.not)(condition), void 0, failAction);
      }
      fail(condition) {
        if (condition === void 0) {
          this.error();
          if (!this.allErrors)
            this.gen.if(false);
          return;
        }
        this.gen.if(condition);
        this.error();
        if (this.allErrors)
          this.gen.endIf();
        else
          this.gen.else();
      }
      fail$data(condition) {
        if (!this.$data)
          return this.fail(condition);
        const { schemaCode } = this;
        this.fail((0, codegen_1._)`${schemaCode} !== undefined && (${(0, codegen_1.or)(this.invalid$data(), condition)})`);
      }
      error(append, errorParams, errorPaths) {
        if (errorParams) {
          this.setParams(errorParams);
          this._error(append, errorPaths);
          this.setParams({});
          return;
        }
        this._error(append, errorPaths);
      }
      _error(append, errorPaths) {
        ;
        (append ? errors_1.reportExtraError : errors_1.reportError)(this, this.def.error, errorPaths);
      }
      $dataError() {
        (0, errors_1.reportError)(this, this.def.$dataError || errors_1.keyword$DataError);
      }
      reset() {
        if (this.errsCount === void 0)
          throw new Error('add "trackErrors" to keyword definition');
        (0, errors_1.resetErrorsCount)(this.gen, this.errsCount);
      }
      ok(cond) {
        if (!this.allErrors)
          this.gen.if(cond);
      }
      setParams(obj, assign) {
        if (assign)
          Object.assign(this.params, obj);
        else
          this.params = obj;
      }
      block$data(valid, codeBlock, $dataValid = codegen_1.nil) {
        this.gen.block(() => {
          this.check$data(valid, $dataValid);
          codeBlock();
        });
      }
      check$data(valid = codegen_1.nil, $dataValid = codegen_1.nil) {
        if (!this.$data)
          return;
        const { gen, schemaCode, schemaType, def } = this;
        gen.if((0, codegen_1.or)((0, codegen_1._)`${schemaCode} === undefined`, $dataValid));
        if (valid !== codegen_1.nil)
          gen.assign(valid, true);
        if (schemaType.length || def.validateSchema) {
          gen.elseIf(this.invalid$data());
          this.$dataError();
          if (valid !== codegen_1.nil)
            gen.assign(valid, false);
        }
        gen.else();
      }
      invalid$data() {
        const { gen, schemaCode, schemaType, def, it } = this;
        return (0, codegen_1.or)(wrong$DataType(), invalid$DataSchema());
        function wrong$DataType() {
          if (schemaType.length) {
            if (!(schemaCode instanceof codegen_1.Name))
              throw new Error("ajv implementation error");
            const st = Array.isArray(schemaType) ? schemaType : [schemaType];
            return (0, codegen_1._)`${(0, dataType_2.checkDataTypes)(st, schemaCode, it.opts.strictNumbers, dataType_2.DataType.Wrong)}`;
          }
          return codegen_1.nil;
        }
        function invalid$DataSchema() {
          if (def.validateSchema) {
            const validateSchemaRef = gen.scopeValue("validate$data", { ref: def.validateSchema });
            return (0, codegen_1._)`!${validateSchemaRef}(${schemaCode})`;
          }
          return codegen_1.nil;
        }
      }
      subschema(appl, valid) {
        const subschema = (0, subschema_1.getSubschema)(this.it, appl);
        (0, subschema_1.extendSubschemaData)(subschema, this.it, appl);
        (0, subschema_1.extendSubschemaMode)(subschema, appl);
        const nextContext = { ...this.it, ...subschema, items: void 0, props: void 0 };
        subschemaCode(nextContext, valid);
        return nextContext;
      }
      mergeEvaluated(schemaCxt, toName) {
        const { it, gen } = this;
        if (!it.opts.unevaluated)
          return;
        if (it.props !== true && schemaCxt.props !== void 0) {
          it.props = util_1.mergeEvaluated.props(gen, schemaCxt.props, it.props, toName);
        }
        if (it.items !== true && schemaCxt.items !== void 0) {
          it.items = util_1.mergeEvaluated.items(gen, schemaCxt.items, it.items, toName);
        }
      }
      mergeValidEvaluated(schemaCxt, valid) {
        const { it, gen } = this;
        if (it.opts.unevaluated && (it.props !== true || it.items !== true)) {
          gen.if(valid, () => this.mergeEvaluated(schemaCxt, codegen_1.Name));
          return true;
        }
      }
    };
    exports.KeywordCxt = KeywordCxt;
    function keywordCode(it, keyword, def, ruleType) {
      const cxt = new KeywordCxt(it, def, keyword);
      if ("code" in def) {
        def.code(cxt, ruleType);
      } else if (cxt.$data && def.validate) {
        (0, keyword_1.funcKeywordCode)(cxt, def);
      } else if ("macro" in def) {
        (0, keyword_1.macroKeywordCode)(cxt, def);
      } else if (def.compile || def.validate) {
        (0, keyword_1.funcKeywordCode)(cxt, def);
      }
    }
    var JSON_POINTER = /^\/(?:[^~]|~0|~1)*$/;
    var RELATIVE_JSON_POINTER = /^([0-9]+)(#|\/(?:[^~]|~0|~1)*)?$/;
    function getData($data, { dataLevel, dataNames, dataPathArr }) {
      let jsonPointer;
      let data;
      if ($data === "")
        return names_1.default.rootData;
      if ($data[0] === "/") {
        if (!JSON_POINTER.test($data))
          throw new Error(`Invalid JSON-pointer: ${$data}`);
        jsonPointer = $data;
        data = names_1.default.rootData;
      } else {
        const matches = RELATIVE_JSON_POINTER.exec($data);
        if (!matches)
          throw new Error(`Invalid JSON-pointer: ${$data}`);
        const up = +matches[1];
        jsonPointer = matches[2];
        if (jsonPointer === "#") {
          if (up >= dataLevel)
            throw new Error(errorMsg("property/index", up));
          return dataPathArr[dataLevel - up];
        }
        if (up > dataLevel)
          throw new Error(errorMsg("data", up));
        data = dataNames[dataLevel - up];
        if (!jsonPointer)
          return data;
      }
      let expr = data;
      const segments = jsonPointer.split("/");
      for (const segment of segments) {
        if (segment) {
          data = (0, codegen_1._)`${data}${(0, codegen_1.getProperty)((0, util_1.unescapeJsonPointer)(segment))}`;
          expr = (0, codegen_1._)`${expr} && ${data}`;
        }
      }
      return expr;
      function errorMsg(pointerType, up) {
        return `Cannot access ${pointerType} ${up} levels up, current level is ${dataLevel}`;
      }
    }
    exports.getData = getData;
  }
});

// mcp/node_modules/ajv/dist/runtime/validation_error.js
var require_validation_error = __commonJS({
  "mcp/node_modules/ajv/dist/runtime/validation_error.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var ValidationError = class extends Error {
      constructor(errors) {
        super("validation failed");
        this.errors = errors;
        this.ajv = this.validation = true;
      }
    };
    exports.default = ValidationError;
  }
});

// mcp/node_modules/ajv/dist/compile/ref_error.js
var require_ref_error = __commonJS({
  "mcp/node_modules/ajv/dist/compile/ref_error.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var resolve_1 = require_resolve();
    var MissingRefError = class extends Error {
      constructor(resolver, baseId, ref, msg) {
        super(msg || `can't resolve reference ${ref} from id ${baseId}`);
        this.missingRef = (0, resolve_1.resolveUrl)(resolver, baseId, ref);
        this.missingSchema = (0, resolve_1.normalizeId)((0, resolve_1.getFullPath)(resolver, this.missingRef));
      }
    };
    exports.default = MissingRefError;
  }
});

// mcp/node_modules/ajv/dist/compile/index.js
var require_compile = __commonJS({
  "mcp/node_modules/ajv/dist/compile/index.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.resolveSchema = exports.getCompilingSchema = exports.resolveRef = exports.compileSchema = exports.SchemaEnv = void 0;
    var codegen_1 = require_codegen();
    var validation_error_1 = require_validation_error();
    var names_1 = require_names();
    var resolve_1 = require_resolve();
    var util_1 = require_util();
    var validate_1 = require_validate();
    var SchemaEnv = class {
      constructor(env) {
        var _a3;
        this.refs = {};
        this.dynamicAnchors = {};
        let schema;
        if (typeof env.schema == "object")
          schema = env.schema;
        this.schema = env.schema;
        this.schemaId = env.schemaId;
        this.root = env.root || this;
        this.baseId = (_a3 = env.baseId) !== null && _a3 !== void 0 ? _a3 : (0, resolve_1.normalizeId)(schema === null || schema === void 0 ? void 0 : schema[env.schemaId || "$id"]);
        this.schemaPath = env.schemaPath;
        this.localRefs = env.localRefs;
        this.meta = env.meta;
        this.$async = schema === null || schema === void 0 ? void 0 : schema.$async;
        this.refs = {};
      }
    };
    exports.SchemaEnv = SchemaEnv;
    function compileSchema(sch) {
      const _sch = getCompilingSchema.call(this, sch);
      if (_sch)
        return _sch;
      const rootId = (0, resolve_1.getFullPath)(this.opts.uriResolver, sch.root.baseId);
      const { es5, lines } = this.opts.code;
      const { ownProperties } = this.opts;
      const gen = new codegen_1.CodeGen(this.scope, { es5, lines, ownProperties });
      let _ValidationError;
      if (sch.$async) {
        _ValidationError = gen.scopeValue("Error", {
          ref: validation_error_1.default,
          code: (0, codegen_1._)`require("ajv/dist/runtime/validation_error").default`
        });
      }
      const validateName = gen.scopeName("validate");
      sch.validateName = validateName;
      const schemaCxt = {
        gen,
        allErrors: this.opts.allErrors,
        data: names_1.default.data,
        parentData: names_1.default.parentData,
        parentDataProperty: names_1.default.parentDataProperty,
        dataNames: [names_1.default.data],
        dataPathArr: [codegen_1.nil],
        // TODO can its length be used as dataLevel if nil is removed?
        dataLevel: 0,
        dataTypes: [],
        definedProperties: /* @__PURE__ */ new Set(),
        topSchemaRef: gen.scopeValue("schema", this.opts.code.source === true ? { ref: sch.schema, code: (0, codegen_1.stringify)(sch.schema) } : { ref: sch.schema }),
        validateName,
        ValidationError: _ValidationError,
        schema: sch.schema,
        schemaEnv: sch,
        rootId,
        baseId: sch.baseId || rootId,
        schemaPath: codegen_1.nil,
        errSchemaPath: sch.schemaPath || (this.opts.jtd ? "" : "#"),
        errorPath: (0, codegen_1._)`""`,
        opts: this.opts,
        self: this
      };
      let sourceCode;
      try {
        this._compilations.add(sch);
        (0, validate_1.validateFunctionCode)(schemaCxt);
        gen.optimize(this.opts.code.optimize);
        const validateCode = gen.toString();
        sourceCode = `${gen.scopeRefs(names_1.default.scope)}return ${validateCode}`;
        if (this.opts.code.process)
          sourceCode = this.opts.code.process(sourceCode, sch);
        const makeValidate = new Function(`${names_1.default.self}`, `${names_1.default.scope}`, sourceCode);
        const validate = makeValidate(this, this.scope.get());
        this.scope.value(validateName, { ref: validate });
        validate.errors = null;
        validate.schema = sch.schema;
        validate.schemaEnv = sch;
        if (sch.$async)
          validate.$async = true;
        if (this.opts.code.source === true) {
          validate.source = { validateName, validateCode, scopeValues: gen._values };
        }
        if (this.opts.unevaluated) {
          const { props, items } = schemaCxt;
          validate.evaluated = {
            props: props instanceof codegen_1.Name ? void 0 : props,
            items: items instanceof codegen_1.Name ? void 0 : items,
            dynamicProps: props instanceof codegen_1.Name,
            dynamicItems: items instanceof codegen_1.Name
          };
          if (validate.source)
            validate.source.evaluated = (0, codegen_1.stringify)(validate.evaluated);
        }
        sch.validate = validate;
        return sch;
      } catch (e) {
        delete sch.validate;
        delete sch.validateName;
        if (sourceCode)
          this.logger.error("Error compiling schema, function code:", sourceCode);
        throw e;
      } finally {
        this._compilations.delete(sch);
      }
    }
    exports.compileSchema = compileSchema;
    function resolveRef(root, baseId, ref) {
      var _a3;
      ref = (0, resolve_1.resolveUrl)(this.opts.uriResolver, baseId, ref);
      const schOrFunc = root.refs[ref];
      if (schOrFunc)
        return schOrFunc;
      let _sch = resolve.call(this, root, ref);
      if (_sch === void 0) {
        const schema = (_a3 = root.localRefs) === null || _a3 === void 0 ? void 0 : _a3[ref];
        const { schemaId } = this.opts;
        if (schema)
          _sch = new SchemaEnv({ schema, schemaId, root, baseId });
      }
      if (_sch === void 0)
        return;
      return root.refs[ref] = inlineOrCompile.call(this, _sch);
    }
    exports.resolveRef = resolveRef;
    function inlineOrCompile(sch) {
      if ((0, resolve_1.inlineRef)(sch.schema, this.opts.inlineRefs))
        return sch.schema;
      return sch.validate ? sch : compileSchema.call(this, sch);
    }
    function getCompilingSchema(schEnv) {
      for (const sch of this._compilations) {
        if (sameSchemaEnv(sch, schEnv))
          return sch;
      }
    }
    exports.getCompilingSchema = getCompilingSchema;
    function sameSchemaEnv(s1, s2) {
      return s1.schema === s2.schema && s1.root === s2.root && s1.baseId === s2.baseId;
    }
    function resolve(root, ref) {
      let sch;
      while (typeof (sch = this.refs[ref]) == "string")
        ref = sch;
      return sch || this.schemas[ref] || resolveSchema.call(this, root, ref);
    }
    function resolveSchema(root, ref) {
      const p = this.opts.uriResolver.parse(ref);
      const refPath = (0, resolve_1._getFullPath)(this.opts.uriResolver, p);
      let baseId = (0, resolve_1.getFullPath)(this.opts.uriResolver, root.baseId, void 0);
      if (Object.keys(root.schema).length > 0 && refPath === baseId) {
        return getJsonPointer.call(this, p, root);
      }
      const id = (0, resolve_1.normalizeId)(refPath);
      const schOrRef = this.refs[id] || this.schemas[id];
      if (typeof schOrRef == "string") {
        const sch = resolveSchema.call(this, root, schOrRef);
        if (typeof (sch === null || sch === void 0 ? void 0 : sch.schema) !== "object")
          return;
        return getJsonPointer.call(this, p, sch);
      }
      if (typeof (schOrRef === null || schOrRef === void 0 ? void 0 : schOrRef.schema) !== "object")
        return;
      if (!schOrRef.validate)
        compileSchema.call(this, schOrRef);
      if (id === (0, resolve_1.normalizeId)(ref)) {
        const { schema } = schOrRef;
        const { schemaId } = this.opts;
        const schId = schema[schemaId];
        if (schId)
          baseId = (0, resolve_1.resolveUrl)(this.opts.uriResolver, baseId, schId);
        return new SchemaEnv({ schema, schemaId, root, baseId });
      }
      return getJsonPointer.call(this, p, schOrRef);
    }
    exports.resolveSchema = resolveSchema;
    var PREVENT_SCOPE_CHANGE = /* @__PURE__ */ new Set([
      "properties",
      "patternProperties",
      "enum",
      "dependencies",
      "definitions"
    ]);
    function getJsonPointer(parsedRef, { baseId, schema, root }) {
      var _a3;
      if (((_a3 = parsedRef.fragment) === null || _a3 === void 0 ? void 0 : _a3[0]) !== "/")
        return;
      for (const part of parsedRef.fragment.slice(1).split("/")) {
        if (typeof schema === "boolean")
          return;
        const partSchema = schema[(0, util_1.unescapeFragment)(part)];
        if (partSchema === void 0)
          return;
        schema = partSchema;
        const schId = typeof schema === "object" && schema[this.opts.schemaId];
        if (!PREVENT_SCOPE_CHANGE.has(part) && schId) {
          baseId = (0, resolve_1.resolveUrl)(this.opts.uriResolver, baseId, schId);
        }
      }
      let env;
      if (typeof schema != "boolean" && schema.$ref && !(0, util_1.schemaHasRulesButRef)(schema, this.RULES)) {
        const $ref = (0, resolve_1.resolveUrl)(this.opts.uriResolver, baseId, schema.$ref);
        env = resolveSchema.call(this, root, $ref);
      }
      const { schemaId } = this.opts;
      env = env || new SchemaEnv({ schema, schemaId, root, baseId });
      if (env.schema !== env.root.schema)
        return env;
      return void 0;
    }
  }
});

// mcp/node_modules/ajv/dist/refs/data.json
var require_data = __commonJS({
  "mcp/node_modules/ajv/dist/refs/data.json"(exports, module) {
    module.exports = {
      $id: "https://raw.githubusercontent.com/ajv-validator/ajv/master/lib/refs/data.json#",
      description: "Meta-schema for $data reference (JSON AnySchema extension proposal)",
      type: "object",
      required: ["$data"],
      properties: {
        $data: {
          type: "string",
          anyOf: [{ format: "relative-json-pointer" }, { format: "json-pointer" }]
        }
      },
      additionalProperties: false
    };
  }
});

// mcp/node_modules/fast-uri/lib/utils.js
var require_utils = __commonJS({
  "mcp/node_modules/fast-uri/lib/utils.js"(exports, module) {
    "use strict";
    var isUUID = RegExp.prototype.test.bind(/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/iu);
    var isIPv4 = RegExp.prototype.test.bind(/^(?:(?:25[0-5]|2[0-4]\d|1\d{2}|[1-9]\d|\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d{2}|[1-9]\d|\d)$/u);
    var isHexPair = RegExp.prototype.test.bind(/^[\da-f]{2}$/iu);
    var isUnreserved = RegExp.prototype.test.bind(/^[\da-z\-._~]$/iu);
    var isPathCharacter = RegExp.prototype.test.bind(/^[\da-z\-._~!$&'()*+,;=:@/]$/iu);
    function stringArrayToHexStripped(input) {
      let acc = "";
      let code = 0;
      let i = 0;
      for (i = 0; i < input.length; i++) {
        code = input[i].charCodeAt(0);
        if (code === 48) {
          continue;
        }
        if (!(code >= 48 && code <= 57 || code >= 65 && code <= 70 || code >= 97 && code <= 102)) {
          return "";
        }
        acc += input[i];
        break;
      }
      for (i += 1; i < input.length; i++) {
        code = input[i].charCodeAt(0);
        if (!(code >= 48 && code <= 57 || code >= 65 && code <= 70 || code >= 97 && code <= 102)) {
          return "";
        }
        acc += input[i];
      }
      return acc;
    }
    var nonSimpleDomain = RegExp.prototype.test.bind(/[^!"$&'()*+,\-.;=_`a-z{}~]/u);
    function consumeIsZone(buffer) {
      buffer.length = 0;
      return true;
    }
    function consumeHextets(buffer, address, output) {
      if (buffer.length) {
        const hex = stringArrayToHexStripped(buffer);
        if (hex !== "") {
          address.push(hex);
        } else {
          output.error = true;
          return false;
        }
        buffer.length = 0;
      }
      return true;
    }
    function getIPV6(input) {
      let tokenCount = 0;
      const output = { error: false, address: "", zone: "" };
      const address = [];
      const buffer = [];
      let endipv6Encountered = false;
      let endIpv6 = false;
      let consume = consumeHextets;
      for (let i = 0; i < input.length; i++) {
        const cursor = input[i];
        if (cursor === "[" || cursor === "]") {
          continue;
        }
        if (cursor === ":") {
          if (endipv6Encountered === true) {
            endIpv6 = true;
          }
          if (!consume(buffer, address, output)) {
            break;
          }
          if (++tokenCount > 7) {
            output.error = true;
            break;
          }
          if (i > 0 && input[i - 1] === ":") {
            endipv6Encountered = true;
          }
          address.push(":");
          continue;
        } else if (cursor === "%") {
          if (!consume(buffer, address, output)) {
            break;
          }
          consume = consumeIsZone;
        } else {
          buffer.push(cursor);
          continue;
        }
      }
      if (buffer.length) {
        if (consume === consumeIsZone) {
          output.zone = buffer.join("");
        } else if (endIpv6) {
          address.push(buffer.join(""));
        } else {
          address.push(stringArrayToHexStripped(buffer));
        }
      }
      output.address = address.join("");
      return output;
    }
    function normalizeIPv6(host) {
      if (findToken(host, ":") < 2) {
        return { host, isIPV6: false };
      }
      const ipv62 = getIPV6(host);
      if (!ipv62.error) {
        let newHost = ipv62.address;
        let escapedHost = ipv62.address;
        if (ipv62.zone) {
          newHost += "%" + ipv62.zone;
          escapedHost += "%25" + ipv62.zone;
        }
        return { host: newHost, isIPV6: true, escapedHost };
      } else {
        return { host, isIPV6: false };
      }
    }
    function findToken(str, token) {
      let ind = 0;
      for (let i = 0; i < str.length; i++) {
        if (str[i] === token) ind++;
      }
      return ind;
    }
    function removeDotSegments(path6) {
      let input = path6;
      const output = [];
      let nextSlash = -1;
      let len = 0;
      while (len = input.length) {
        if (len === 1) {
          if (input === ".") {
            break;
          } else if (input === "/") {
            output.push("/");
            break;
          } else {
            output.push(input);
            break;
          }
        } else if (len === 2) {
          if (input[0] === ".") {
            if (input[1] === ".") {
              break;
            } else if (input[1] === "/") {
              input = input.slice(2);
              continue;
            }
          } else if (input[0] === "/") {
            if (input[1] === "." || input[1] === "/") {
              output.push("/");
              break;
            }
          }
        } else if (len === 3) {
          if (input === "/..") {
            if (output.length !== 0) {
              output.pop();
            }
            output.push("/");
            break;
          }
        }
        if (input[0] === ".") {
          if (input[1] === ".") {
            if (input[2] === "/") {
              input = input.slice(3);
              continue;
            }
          } else if (input[1] === "/") {
            input = input.slice(2);
            continue;
          }
        } else if (input[0] === "/") {
          if (input[1] === ".") {
            if (input[2] === "/") {
              input = input.slice(2);
              continue;
            } else if (input[2] === ".") {
              if (input[3] === "/") {
                input = input.slice(3);
                if (output.length !== 0) {
                  output.pop();
                }
                continue;
              }
            }
          }
        }
        if ((nextSlash = input.indexOf("/", 1)) === -1) {
          output.push(input);
          break;
        } else {
          output.push(input.slice(0, nextSlash));
          input = input.slice(nextSlash);
        }
      }
      return output.join("");
    }
    var HOST_DELIMS = { "@": "%40", "/": "%2F", "?": "%3F", "#": "%23", ":": "%3A" };
    var HOST_DELIM_RE = /[@/?#:]/g;
    var HOST_DELIM_NO_COLON_RE = /[@/?#]/g;
    function reescapeHostDelimiters(host, isIP) {
      const re = isIP ? HOST_DELIM_NO_COLON_RE : HOST_DELIM_RE;
      re.lastIndex = 0;
      return host.replace(re, (ch) => HOST_DELIMS[ch]);
    }
    function normalizePercentEncoding(input, decodeUnreserved = false) {
      if (input.indexOf("%") === -1) {
        return input;
      }
      let output = "";
      for (let i = 0; i < input.length; i++) {
        if (input[i] === "%" && i + 2 < input.length) {
          const hex = input.slice(i + 1, i + 3);
          if (isHexPair(hex)) {
            const normalizedHex = hex.toUpperCase();
            const decoded = String.fromCharCode(parseInt(normalizedHex, 16));
            if (decodeUnreserved && isUnreserved(decoded)) {
              output += decoded;
            } else {
              output += "%" + normalizedHex;
            }
            i += 2;
            continue;
          }
        }
        output += input[i];
      }
      return output;
    }
    function normalizePathEncoding(input) {
      let output = "";
      for (let i = 0; i < input.length; i++) {
        if (input[i] === "%" && i + 2 < input.length) {
          const hex = input.slice(i + 1, i + 3);
          if (isHexPair(hex)) {
            const normalizedHex = hex.toUpperCase();
            const decoded = String.fromCharCode(parseInt(normalizedHex, 16));
            if (decoded !== "." && isUnreserved(decoded)) {
              output += decoded;
            } else {
              output += "%" + normalizedHex;
            }
            i += 2;
            continue;
          }
        }
        if (isPathCharacter(input[i])) {
          output += input[i];
        } else {
          output += escape(input[i]);
        }
      }
      return output;
    }
    function escapePreservingEscapes(input) {
      let output = "";
      for (let i = 0; i < input.length; i++) {
        if (input[i] === "%" && i + 2 < input.length) {
          const hex = input.slice(i + 1, i + 3);
          if (isHexPair(hex)) {
            output += "%" + hex.toUpperCase();
            i += 2;
            continue;
          }
        }
        output += escape(input[i]);
      }
      return output;
    }
    function recomposeAuthority(component) {
      const uriTokens = [];
      if (component.userinfo !== void 0) {
        uriTokens.push(component.userinfo);
        uriTokens.push("@");
      }
      if (component.host !== void 0) {
        let host = unescape(component.host);
        if (!isIPv4(host)) {
          const ipV6res = normalizeIPv6(host);
          if (ipV6res.isIPV6 === true) {
            host = `[${ipV6res.escapedHost}]`;
          } else {
            host = reescapeHostDelimiters(host, false);
          }
        }
        uriTokens.push(host);
      }
      if (typeof component.port === "number" || typeof component.port === "string") {
        uriTokens.push(":");
        uriTokens.push(String(component.port));
      }
      return uriTokens.length ? uriTokens.join("") : void 0;
    }
    module.exports = {
      nonSimpleDomain,
      recomposeAuthority,
      reescapeHostDelimiters,
      normalizePercentEncoding,
      normalizePathEncoding,
      escapePreservingEscapes,
      removeDotSegments,
      isIPv4,
      isUUID,
      normalizeIPv6,
      stringArrayToHexStripped
    };
  }
});

// mcp/node_modules/fast-uri/lib/schemes.js
var require_schemes = __commonJS({
  "mcp/node_modules/fast-uri/lib/schemes.js"(exports, module) {
    "use strict";
    var { isUUID } = require_utils();
    var URN_REG = /([\da-z][\d\-a-z]{0,31}):((?:[\w!$'()*+,\-.:;=@]|%[\da-f]{2})+)/iu;
    var supportedSchemeNames = (
      /** @type {const} */
      [
        "http",
        "https",
        "ws",
        "wss",
        "urn",
        "urn:uuid"
      ]
    );
    function isValidSchemeName(name) {
      return supportedSchemeNames.indexOf(
        /** @type {*} */
        name
      ) !== -1;
    }
    function wsIsSecure(wsComponent) {
      if (wsComponent.secure === true) {
        return true;
      } else if (wsComponent.secure === false) {
        return false;
      } else if (wsComponent.scheme) {
        return wsComponent.scheme.length === 3 && (wsComponent.scheme[0] === "w" || wsComponent.scheme[0] === "W") && (wsComponent.scheme[1] === "s" || wsComponent.scheme[1] === "S") && (wsComponent.scheme[2] === "s" || wsComponent.scheme[2] === "S");
      } else {
        return false;
      }
    }
    function httpParse(component) {
      if (!component.host) {
        component.error = component.error || "HTTP URIs must have a host.";
      }
      return component;
    }
    function httpSerialize(component) {
      const secure = String(component.scheme).toLowerCase() === "https";
      if (component.port === (secure ? 443 : 80) || component.port === "") {
        component.port = void 0;
      }
      if (!component.path) {
        component.path = "/";
      }
      return component;
    }
    function wsParse(wsComponent) {
      wsComponent.secure = wsIsSecure(wsComponent);
      wsComponent.resourceName = (wsComponent.path || "/") + (wsComponent.query ? "?" + wsComponent.query : "");
      wsComponent.path = void 0;
      wsComponent.query = void 0;
      return wsComponent;
    }
    function wsSerialize(wsComponent) {
      if (wsComponent.port === (wsIsSecure(wsComponent) ? 443 : 80) || wsComponent.port === "") {
        wsComponent.port = void 0;
      }
      if (typeof wsComponent.secure === "boolean") {
        wsComponent.scheme = wsComponent.secure ? "wss" : "ws";
        wsComponent.secure = void 0;
      }
      if (wsComponent.resourceName) {
        const [path6, query] = wsComponent.resourceName.split("?");
        wsComponent.path = path6 && path6 !== "/" ? path6 : void 0;
        wsComponent.query = query;
        wsComponent.resourceName = void 0;
      }
      wsComponent.fragment = void 0;
      return wsComponent;
    }
    function urnParse(urnComponent, options) {
      if (!urnComponent.path) {
        urnComponent.error = "URN can not be parsed";
        return urnComponent;
      }
      const matches = urnComponent.path.match(URN_REG);
      if (matches) {
        const scheme = options.scheme || urnComponent.scheme || "urn";
        urnComponent.nid = matches[1].toLowerCase();
        urnComponent.nss = matches[2];
        const urnScheme = `${scheme}:${options.nid || urnComponent.nid}`;
        const schemeHandler = getSchemeHandler(urnScheme);
        urnComponent.path = void 0;
        if (schemeHandler) {
          urnComponent = schemeHandler.parse(urnComponent, options);
        }
      } else {
        urnComponent.error = urnComponent.error || "URN can not be parsed.";
      }
      return urnComponent;
    }
    function urnSerialize(urnComponent, options) {
      if (urnComponent.nid === void 0) {
        throw new Error("URN without nid cannot be serialized");
      }
      const scheme = options.scheme || urnComponent.scheme || "urn";
      const nid = urnComponent.nid.toLowerCase();
      const urnScheme = `${scheme}:${options.nid || nid}`;
      const schemeHandler = getSchemeHandler(urnScheme);
      if (schemeHandler) {
        urnComponent = schemeHandler.serialize(urnComponent, options);
      }
      const uriComponent = urnComponent;
      const nss = urnComponent.nss;
      uriComponent.path = `${nid || options.nid}:${nss}`;
      options.skipEscape = true;
      return uriComponent;
    }
    function urnuuidParse(urnComponent, options) {
      const uuidComponent = urnComponent;
      uuidComponent.uuid = uuidComponent.nss;
      uuidComponent.nss = void 0;
      if (!options.tolerant && (!uuidComponent.uuid || !isUUID(uuidComponent.uuid))) {
        uuidComponent.error = uuidComponent.error || "UUID is not valid.";
      }
      return uuidComponent;
    }
    function urnuuidSerialize(uuidComponent) {
      const urnComponent = uuidComponent;
      urnComponent.nss = (uuidComponent.uuid || "").toLowerCase();
      return urnComponent;
    }
    var http = (
      /** @type {SchemeHandler} */
      {
        scheme: "http",
        domainHost: true,
        parse: httpParse,
        serialize: httpSerialize
      }
    );
    var https = (
      /** @type {SchemeHandler} */
      {
        scheme: "https",
        domainHost: http.domainHost,
        parse: httpParse,
        serialize: httpSerialize
      }
    );
    var ws = (
      /** @type {SchemeHandler} */
      {
        scheme: "ws",
        domainHost: true,
        parse: wsParse,
        serialize: wsSerialize
      }
    );
    var wss = (
      /** @type {SchemeHandler} */
      {
        scheme: "wss",
        domainHost: ws.domainHost,
        parse: ws.parse,
        serialize: ws.serialize
      }
    );
    var urn = (
      /** @type {SchemeHandler} */
      {
        scheme: "urn",
        parse: urnParse,
        serialize: urnSerialize,
        skipNormalize: true
      }
    );
    var urnuuid = (
      /** @type {SchemeHandler} */
      {
        scheme: "urn:uuid",
        parse: urnuuidParse,
        serialize: urnuuidSerialize,
        skipNormalize: true
      }
    );
    var SCHEMES = (
      /** @type {Record<SchemeName, SchemeHandler>} */
      {
        http,
        https,
        ws,
        wss,
        urn,
        "urn:uuid": urnuuid
      }
    );
    Object.setPrototypeOf(SCHEMES, null);
    function getSchemeHandler(scheme) {
      return scheme && (SCHEMES[
        /** @type {SchemeName} */
        scheme
      ] || SCHEMES[
        /** @type {SchemeName} */
        scheme.toLowerCase()
      ]) || void 0;
    }
    module.exports = {
      wsIsSecure,
      SCHEMES,
      isValidSchemeName,
      getSchemeHandler
    };
  }
});

// mcp/node_modules/fast-uri/index.js
var require_fast_uri = __commonJS({
  "mcp/node_modules/fast-uri/index.js"(exports, module) {
    "use strict";
    var { normalizeIPv6, removeDotSegments, recomposeAuthority, normalizePercentEncoding, normalizePathEncoding, escapePreservingEscapes, reescapeHostDelimiters, isIPv4, nonSimpleDomain } = require_utils();
    var { SCHEMES, getSchemeHandler } = require_schemes();
    function normalize(uri, options) {
      if (typeof uri === "string") {
        uri = /** @type {T} */
        normalizeString(uri, options);
      } else if (typeof uri === "object") {
        uri = /** @type {T} */
        parse4(serialize(uri, options), options);
      }
      return uri;
    }
    function resolve(baseURI, relativeURI, options) {
      const schemelessOptions = options ? Object.assign({ scheme: "null" }, options) : { scheme: "null" };
      const resolved = resolveComponent(parse4(baseURI, schemelessOptions), parse4(relativeURI, schemelessOptions), schemelessOptions, true);
      schemelessOptions.skipEscape = true;
      return serialize(resolved, schemelessOptions);
    }
    function resolveComponent(base, relative, options, skipNormalization) {
      const target = {};
      if (!skipNormalization) {
        base = parse4(serialize(base, options), options);
        relative = parse4(serialize(relative, options), options);
      }
      options = options || {};
      if (!options.tolerant && relative.scheme) {
        target.scheme = relative.scheme;
        target.userinfo = relative.userinfo;
        target.host = relative.host;
        target.port = relative.port;
        target.path = removeDotSegments(relative.path || "");
        target.query = relative.query;
      } else {
        if (relative.userinfo !== void 0 || relative.host !== void 0 || relative.port !== void 0) {
          target.userinfo = relative.userinfo;
          target.host = relative.host;
          target.port = relative.port;
          target.path = removeDotSegments(relative.path || "");
          target.query = relative.query;
        } else {
          if (!relative.path) {
            target.path = base.path;
            if (relative.query !== void 0) {
              target.query = relative.query;
            } else {
              target.query = base.query;
            }
          } else {
            if (relative.path[0] === "/") {
              target.path = removeDotSegments(relative.path);
            } else {
              if ((base.userinfo !== void 0 || base.host !== void 0 || base.port !== void 0) && !base.path) {
                target.path = "/" + relative.path;
              } else if (!base.path) {
                target.path = relative.path;
              } else {
                target.path = base.path.slice(0, base.path.lastIndexOf("/") + 1) + relative.path;
              }
              target.path = removeDotSegments(target.path);
            }
            target.query = relative.query;
          }
          target.userinfo = base.userinfo;
          target.host = base.host;
          target.port = base.port;
        }
        target.scheme = base.scheme;
      }
      target.fragment = relative.fragment;
      return target;
    }
    function equal(uriA, uriB, options) {
      const normalizedA = normalizeComparableURI(uriA, options);
      const normalizedB = normalizeComparableURI(uriB, options);
      return normalizedA !== void 0 && normalizedB !== void 0 && normalizedA.toLowerCase() === normalizedB.toLowerCase();
    }
    function serialize(cmpts, opts) {
      const component = {
        host: cmpts.host,
        scheme: cmpts.scheme,
        userinfo: cmpts.userinfo,
        port: cmpts.port,
        path: cmpts.path,
        query: cmpts.query,
        nid: cmpts.nid,
        nss: cmpts.nss,
        uuid: cmpts.uuid,
        fragment: cmpts.fragment,
        reference: cmpts.reference,
        resourceName: cmpts.resourceName,
        secure: cmpts.secure,
        error: ""
      };
      const options = Object.assign({}, opts);
      const uriTokens = [];
      const schemeHandler = getSchemeHandler(options.scheme || component.scheme);
      if (schemeHandler && schemeHandler.serialize) schemeHandler.serialize(component, options);
      if (component.path !== void 0) {
        if (!options.skipEscape) {
          component.path = escapePreservingEscapes(component.path);
          if (component.scheme !== void 0) {
            component.path = component.path.split("%3A").join(":");
          }
        } else {
          component.path = normalizePercentEncoding(component.path);
        }
      }
      if (options.reference !== "suffix" && component.scheme) {
        uriTokens.push(component.scheme, ":");
      }
      const authority = recomposeAuthority(component);
      if (authority !== void 0) {
        if (options.reference !== "suffix") {
          uriTokens.push("//");
        }
        uriTokens.push(authority);
        if (component.path && component.path[0] !== "/") {
          uriTokens.push("/");
        }
      }
      if (component.path !== void 0) {
        let s = component.path;
        if (!options.absolutePath && (!schemeHandler || !schemeHandler.absolutePath)) {
          s = removeDotSegments(s);
        }
        if (authority === void 0 && s[0] === "/" && s[1] === "/") {
          s = "/%2F" + s.slice(2);
        }
        uriTokens.push(s);
      }
      if (component.query !== void 0) {
        uriTokens.push("?", component.query);
      }
      if (component.fragment !== void 0) {
        uriTokens.push("#", component.fragment);
      }
      return uriTokens.join("");
    }
    var URI_PARSE = /^(?:([^#/:?]+):)?(?:\/\/((?:([^#/?@]*)@)?(\[[^#/?\]]+\]|[^#/:?]*)(?::(\d*))?))?([^#?]*)(?:\?([^#]*))?(?:#((?:.|[\n\r])*))?/u;
    function getParseError(parsed, matches) {
      if (matches[2] !== void 0 && parsed.path && parsed.path[0] !== "/") {
        return 'URI path must start with "/" when authority is present.';
      }
      if (typeof parsed.port === "number" && (parsed.port < 0 || parsed.port > 65535)) {
        return "URI port is malformed.";
      }
      return void 0;
    }
    function parseWithStatus(uri, opts) {
      const options = Object.assign({}, opts);
      const parsed = {
        scheme: void 0,
        userinfo: void 0,
        host: "",
        port: void 0,
        path: "",
        query: void 0,
        fragment: void 0
      };
      let malformedAuthorityOrPort = false;
      let isIP = false;
      if (options.reference === "suffix") {
        if (options.scheme) {
          uri = options.scheme + ":" + uri;
        } else {
          uri = "//" + uri;
        }
      }
      const matches = uri.match(URI_PARSE);
      if (matches) {
        parsed.scheme = matches[1];
        parsed.userinfo = matches[3];
        parsed.host = matches[4];
        parsed.port = parseInt(matches[5], 10);
        parsed.path = matches[6] || "";
        parsed.query = matches[7];
        parsed.fragment = matches[8];
        if (isNaN(parsed.port)) {
          parsed.port = matches[5];
        }
        const parseError = getParseError(parsed, matches);
        if (parseError !== void 0) {
          parsed.error = parsed.error || parseError;
          malformedAuthorityOrPort = true;
        }
        if (parsed.host) {
          const ipv4result = isIPv4(parsed.host);
          if (ipv4result === false) {
            const ipv6result = normalizeIPv6(parsed.host);
            parsed.host = ipv6result.host.toLowerCase();
            isIP = ipv6result.isIPV6;
          } else {
            isIP = true;
          }
        }
        if (parsed.scheme === void 0 && parsed.userinfo === void 0 && parsed.host === void 0 && parsed.port === void 0 && parsed.query === void 0 && !parsed.path) {
          parsed.reference = "same-document";
        } else if (parsed.scheme === void 0) {
          parsed.reference = "relative";
        } else if (parsed.fragment === void 0) {
          parsed.reference = "absolute";
        } else {
          parsed.reference = "uri";
        }
        if (options.reference && options.reference !== "suffix" && options.reference !== parsed.reference) {
          parsed.error = parsed.error || "URI is not a " + options.reference + " reference.";
        }
        const schemeHandler = getSchemeHandler(options.scheme || parsed.scheme);
        if (!options.unicodeSupport && (!schemeHandler || !schemeHandler.unicodeSupport)) {
          if (parsed.host && (options.domainHost || schemeHandler && schemeHandler.domainHost) && isIP === false && nonSimpleDomain(parsed.host)) {
            try {
              parsed.host = URL.domainToASCII(parsed.host.toLowerCase());
            } catch (e) {
              parsed.error = parsed.error || "Host's domain name can not be converted to ASCII: " + e;
            }
          }
        }
        if (!schemeHandler || schemeHandler && !schemeHandler.skipNormalize) {
          if (uri.indexOf("%") !== -1) {
            if (parsed.scheme !== void 0) {
              parsed.scheme = unescape(parsed.scheme);
            }
            if (parsed.host !== void 0) {
              parsed.host = reescapeHostDelimiters(unescape(parsed.host), isIP);
            }
          }
          if (parsed.path) {
            parsed.path = normalizePathEncoding(parsed.path);
          }
          if (parsed.fragment) {
            try {
              parsed.fragment = encodeURI(decodeURIComponent(parsed.fragment));
            } catch {
              parsed.error = parsed.error || "URI malformed";
            }
          }
        }
        if (schemeHandler && schemeHandler.parse) {
          schemeHandler.parse(parsed, options);
        }
      } else {
        parsed.error = parsed.error || "URI can not be parsed.";
      }
      return { parsed, malformedAuthorityOrPort };
    }
    function parse4(uri, opts) {
      return parseWithStatus(uri, opts).parsed;
    }
    function normalizeString(uri, opts) {
      return normalizeStringWithStatus(uri, opts).normalized;
    }
    function normalizeStringWithStatus(uri, opts) {
      const { parsed, malformedAuthorityOrPort } = parseWithStatus(uri, opts);
      return {
        normalized: malformedAuthorityOrPort ? uri : serialize(parsed, opts),
        malformedAuthorityOrPort
      };
    }
    function normalizeComparableURI(uri, opts) {
      if (typeof uri === "string") {
        const { normalized, malformedAuthorityOrPort } = normalizeStringWithStatus(uri, opts);
        return malformedAuthorityOrPort ? void 0 : normalized;
      }
      if (typeof uri === "object") {
        return serialize(uri, opts);
      }
    }
    var fastUri = {
      SCHEMES,
      normalize,
      resolve,
      resolveComponent,
      equal,
      serialize,
      parse: parse4
    };
    module.exports = fastUri;
    module.exports.default = fastUri;
    module.exports.fastUri = fastUri;
  }
});

// mcp/node_modules/ajv/dist/runtime/uri.js
var require_uri = __commonJS({
  "mcp/node_modules/ajv/dist/runtime/uri.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var uri = require_fast_uri();
    uri.code = 'require("ajv/dist/runtime/uri").default';
    exports.default = uri;
  }
});

// mcp/node_modules/ajv/dist/core.js
var require_core = __commonJS({
  "mcp/node_modules/ajv/dist/core.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.CodeGen = exports.Name = exports.nil = exports.stringify = exports.str = exports._ = exports.KeywordCxt = void 0;
    var validate_1 = require_validate();
    Object.defineProperty(exports, "KeywordCxt", { enumerable: true, get: function() {
      return validate_1.KeywordCxt;
    } });
    var codegen_1 = require_codegen();
    Object.defineProperty(exports, "_", { enumerable: true, get: function() {
      return codegen_1._;
    } });
    Object.defineProperty(exports, "str", { enumerable: true, get: function() {
      return codegen_1.str;
    } });
    Object.defineProperty(exports, "stringify", { enumerable: true, get: function() {
      return codegen_1.stringify;
    } });
    Object.defineProperty(exports, "nil", { enumerable: true, get: function() {
      return codegen_1.nil;
    } });
    Object.defineProperty(exports, "Name", { enumerable: true, get: function() {
      return codegen_1.Name;
    } });
    Object.defineProperty(exports, "CodeGen", { enumerable: true, get: function() {
      return codegen_1.CodeGen;
    } });
    var validation_error_1 = require_validation_error();
    var ref_error_1 = require_ref_error();
    var rules_1 = require_rules();
    var compile_1 = require_compile();
    var codegen_2 = require_codegen();
    var resolve_1 = require_resolve();
    var dataType_1 = require_dataType();
    var util_1 = require_util();
    var $dataRefSchema = require_data();
    var uri_1 = require_uri();
    var defaultRegExp = (str, flags) => new RegExp(str, flags);
    defaultRegExp.code = "new RegExp";
    var META_IGNORE_OPTIONS = ["removeAdditional", "useDefaults", "coerceTypes"];
    var EXT_SCOPE_NAMES = /* @__PURE__ */ new Set([
      "validate",
      "serialize",
      "parse",
      "wrapper",
      "root",
      "schema",
      "keyword",
      "pattern",
      "formats",
      "validate$data",
      "func",
      "obj",
      "Error"
    ]);
    var removedOptions = {
      errorDataPath: "",
      format: "`validateFormats: false` can be used instead.",
      nullable: '"nullable" keyword is supported by default.',
      jsonPointers: "Deprecated jsPropertySyntax can be used instead.",
      extendRefs: "Deprecated ignoreKeywordsWithRef can be used instead.",
      missingRefs: "Pass empty schema with $id that should be ignored to ajv.addSchema.",
      processCode: "Use option `code: {process: (code, schemaEnv: object) => string}`",
      sourceCode: "Use option `code: {source: true}`",
      strictDefaults: "It is default now, see option `strict`.",
      strictKeywords: "It is default now, see option `strict`.",
      uniqueItems: '"uniqueItems" keyword is always validated.',
      unknownFormats: "Disable strict mode or pass `true` to `ajv.addFormat` (or `formats` option).",
      cache: "Map is used as cache, schema object as key.",
      serialize: "Map is used as cache, schema object as key.",
      ajvErrors: "It is default now."
    };
    var deprecatedOptions = {
      ignoreKeywordsWithRef: "",
      jsPropertySyntax: "",
      unicode: '"minLength"/"maxLength" account for unicode characters by default.'
    };
    var MAX_EXPRESSION = 200;
    function requiredOptions(o) {
      var _a3, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0;
      const s = o.strict;
      const _optz = (_a3 = o.code) === null || _a3 === void 0 ? void 0 : _a3.optimize;
      const optimize = _optz === true || _optz === void 0 ? 1 : _optz || 0;
      const regExp = (_c = (_b = o.code) === null || _b === void 0 ? void 0 : _b.regExp) !== null && _c !== void 0 ? _c : defaultRegExp;
      const uriResolver = (_d = o.uriResolver) !== null && _d !== void 0 ? _d : uri_1.default;
      return {
        strictSchema: (_f = (_e = o.strictSchema) !== null && _e !== void 0 ? _e : s) !== null && _f !== void 0 ? _f : true,
        strictNumbers: (_h = (_g = o.strictNumbers) !== null && _g !== void 0 ? _g : s) !== null && _h !== void 0 ? _h : true,
        strictTypes: (_k = (_j = o.strictTypes) !== null && _j !== void 0 ? _j : s) !== null && _k !== void 0 ? _k : "log",
        strictTuples: (_m = (_l = o.strictTuples) !== null && _l !== void 0 ? _l : s) !== null && _m !== void 0 ? _m : "log",
        strictRequired: (_p = (_o = o.strictRequired) !== null && _o !== void 0 ? _o : s) !== null && _p !== void 0 ? _p : false,
        code: o.code ? { ...o.code, optimize, regExp } : { optimize, regExp },
        loopRequired: (_q = o.loopRequired) !== null && _q !== void 0 ? _q : MAX_EXPRESSION,
        loopEnum: (_r = o.loopEnum) !== null && _r !== void 0 ? _r : MAX_EXPRESSION,
        meta: (_s = o.meta) !== null && _s !== void 0 ? _s : true,
        messages: (_t = o.messages) !== null && _t !== void 0 ? _t : true,
        inlineRefs: (_u = o.inlineRefs) !== null && _u !== void 0 ? _u : true,
        schemaId: (_v = o.schemaId) !== null && _v !== void 0 ? _v : "$id",
        addUsedSchema: (_w = o.addUsedSchema) !== null && _w !== void 0 ? _w : true,
        validateSchema: (_x = o.validateSchema) !== null && _x !== void 0 ? _x : true,
        validateFormats: (_y = o.validateFormats) !== null && _y !== void 0 ? _y : true,
        unicodeRegExp: (_z = o.unicodeRegExp) !== null && _z !== void 0 ? _z : true,
        int32range: (_0 = o.int32range) !== null && _0 !== void 0 ? _0 : true,
        uriResolver
      };
    }
    var Ajv2 = class {
      constructor(opts = {}) {
        this.schemas = {};
        this.refs = {};
        this.formats = /* @__PURE__ */ Object.create(null);
        this._compilations = /* @__PURE__ */ new Set();
        this._loading = {};
        this._cache = /* @__PURE__ */ new Map();
        opts = this.opts = { ...opts, ...requiredOptions(opts) };
        const { es5, lines } = this.opts.code;
        this.scope = new codegen_2.ValueScope({ scope: {}, prefixes: EXT_SCOPE_NAMES, es5, lines });
        this.logger = getLogger(opts.logger);
        const formatOpt = opts.validateFormats;
        opts.validateFormats = false;
        this.RULES = (0, rules_1.getRules)();
        checkOptions.call(this, removedOptions, opts, "NOT SUPPORTED");
        checkOptions.call(this, deprecatedOptions, opts, "DEPRECATED", "warn");
        this._metaOpts = getMetaSchemaOptions.call(this);
        if (opts.formats)
          addInitialFormats.call(this);
        this._addVocabularies();
        this._addDefaultMetaSchema();
        if (opts.keywords)
          addInitialKeywords.call(this, opts.keywords);
        if (typeof opts.meta == "object")
          this.addMetaSchema(opts.meta);
        addInitialSchemas.call(this);
        opts.validateFormats = formatOpt;
      }
      _addVocabularies() {
        this.addKeyword("$async");
      }
      _addDefaultMetaSchema() {
        const { $data, meta: meta2, schemaId } = this.opts;
        let _dataRefSchema = $dataRefSchema;
        if (schemaId === "id") {
          _dataRefSchema = { ...$dataRefSchema };
          _dataRefSchema.id = _dataRefSchema.$id;
          delete _dataRefSchema.$id;
        }
        if (meta2 && $data)
          this.addMetaSchema(_dataRefSchema, _dataRefSchema[schemaId], false);
      }
      defaultMeta() {
        const { meta: meta2, schemaId } = this.opts;
        return this.opts.defaultMeta = typeof meta2 == "object" ? meta2[schemaId] || meta2 : void 0;
      }
      validate(schemaKeyRef, data) {
        let v;
        if (typeof schemaKeyRef == "string") {
          v = this.getSchema(schemaKeyRef);
          if (!v)
            throw new Error(`no schema with key or ref "${schemaKeyRef}"`);
        } else {
          v = this.compile(schemaKeyRef);
        }
        const valid = v(data);
        if (!("$async" in v))
          this.errors = v.errors;
        return valid;
      }
      compile(schema, _meta) {
        const sch = this._addSchema(schema, _meta);
        return sch.validate || this._compileSchemaEnv(sch);
      }
      compileAsync(schema, meta2) {
        if (typeof this.opts.loadSchema != "function") {
          throw new Error("options.loadSchema should be a function");
        }
        const { loadSchema } = this.opts;
        return runCompileAsync.call(this, schema, meta2);
        async function runCompileAsync(_schema, _meta) {
          await loadMetaSchema.call(this, _schema.$schema);
          const sch = this._addSchema(_schema, _meta);
          return sch.validate || _compileAsync.call(this, sch);
        }
        async function loadMetaSchema($ref) {
          if ($ref && !this.getSchema($ref)) {
            await runCompileAsync.call(this, { $ref }, true);
          }
        }
        async function _compileAsync(sch) {
          try {
            return this._compileSchemaEnv(sch);
          } catch (e) {
            if (!(e instanceof ref_error_1.default))
              throw e;
            checkLoaded.call(this, e);
            await loadMissingSchema.call(this, e.missingSchema);
            return _compileAsync.call(this, sch);
          }
        }
        function checkLoaded({ missingSchema: ref, missingRef }) {
          if (this.refs[ref]) {
            throw new Error(`AnySchema ${ref} is loaded but ${missingRef} cannot be resolved`);
          }
        }
        async function loadMissingSchema(ref) {
          const _schema = await _loadSchema.call(this, ref);
          if (!this.refs[ref])
            await loadMetaSchema.call(this, _schema.$schema);
          if (!this.refs[ref])
            this.addSchema(_schema, ref, meta2);
        }
        async function _loadSchema(ref) {
          const p = this._loading[ref];
          if (p)
            return p;
          try {
            return await (this._loading[ref] = loadSchema(ref));
          } finally {
            delete this._loading[ref];
          }
        }
      }
      // Adds schema to the instance
      addSchema(schema, key, _meta, _validateSchema = this.opts.validateSchema) {
        if (Array.isArray(schema)) {
          for (const sch of schema)
            this.addSchema(sch, void 0, _meta, _validateSchema);
          return this;
        }
        let id;
        if (typeof schema === "object") {
          const { schemaId } = this.opts;
          id = schema[schemaId];
          if (id !== void 0 && typeof id != "string") {
            throw new Error(`schema ${schemaId} must be string`);
          }
        }
        key = (0, resolve_1.normalizeId)(key || id);
        this._checkUnique(key);
        this.schemas[key] = this._addSchema(schema, _meta, key, _validateSchema, true);
        return this;
      }
      // Add schema that will be used to validate other schemas
      // options in META_IGNORE_OPTIONS are alway set to false
      addMetaSchema(schema, key, _validateSchema = this.opts.validateSchema) {
        this.addSchema(schema, key, true, _validateSchema);
        return this;
      }
      //  Validate schema against its meta-schema
      validateSchema(schema, throwOrLogError) {
        if (typeof schema == "boolean")
          return true;
        let $schema;
        $schema = schema.$schema;
        if ($schema !== void 0 && typeof $schema != "string") {
          throw new Error("$schema must be a string");
        }
        $schema = $schema || this.opts.defaultMeta || this.defaultMeta();
        if (!$schema) {
          this.logger.warn("meta-schema not available");
          this.errors = null;
          return true;
        }
        const valid = this.validate($schema, schema);
        if (!valid && throwOrLogError) {
          const message = "schema is invalid: " + this.errorsText();
          if (this.opts.validateSchema === "log")
            this.logger.error(message);
          else
            throw new Error(message);
        }
        return valid;
      }
      // Get compiled schema by `key` or `ref`.
      // (`key` that was passed to `addSchema` or full schema reference - `schema.$id` or resolved id)
      getSchema(keyRef) {
        let sch;
        while (typeof (sch = getSchEnv.call(this, keyRef)) == "string")
          keyRef = sch;
        if (sch === void 0) {
          const { schemaId } = this.opts;
          const root = new compile_1.SchemaEnv({ schema: {}, schemaId });
          sch = compile_1.resolveSchema.call(this, root, keyRef);
          if (!sch)
            return;
          this.refs[keyRef] = sch;
        }
        return sch.validate || this._compileSchemaEnv(sch);
      }
      // Remove cached schema(s).
      // If no parameter is passed all schemas but meta-schemas are removed.
      // If RegExp is passed all schemas with key/id matching pattern but meta-schemas are removed.
      // Even if schema is referenced by other schemas it still can be removed as other schemas have local references.
      removeSchema(schemaKeyRef) {
        if (schemaKeyRef instanceof RegExp) {
          this._removeAllSchemas(this.schemas, schemaKeyRef);
          this._removeAllSchemas(this.refs, schemaKeyRef);
          return this;
        }
        switch (typeof schemaKeyRef) {
          case "undefined":
            this._removeAllSchemas(this.schemas);
            this._removeAllSchemas(this.refs);
            this._cache.clear();
            return this;
          case "string": {
            const sch = getSchEnv.call(this, schemaKeyRef);
            if (typeof sch == "object")
              this._cache.delete(sch.schema);
            delete this.schemas[schemaKeyRef];
            delete this.refs[schemaKeyRef];
            return this;
          }
          case "object": {
            const cacheKey = schemaKeyRef;
            this._cache.delete(cacheKey);
            let id = schemaKeyRef[this.opts.schemaId];
            if (id) {
              id = (0, resolve_1.normalizeId)(id);
              delete this.schemas[id];
              delete this.refs[id];
            }
            return this;
          }
          default:
            throw new Error("ajv.removeSchema: invalid parameter");
        }
      }
      // add "vocabulary" - a collection of keywords
      addVocabulary(definitions) {
        for (const def of definitions)
          this.addKeyword(def);
        return this;
      }
      addKeyword(kwdOrDef, def) {
        let keyword;
        if (typeof kwdOrDef == "string") {
          keyword = kwdOrDef;
          if (typeof def == "object") {
            this.logger.warn("these parameters are deprecated, see docs for addKeyword");
            def.keyword = keyword;
          }
        } else if (typeof kwdOrDef == "object" && def === void 0) {
          def = kwdOrDef;
          keyword = def.keyword;
          if (Array.isArray(keyword) && !keyword.length) {
            throw new Error("addKeywords: keyword must be string or non-empty array");
          }
        } else {
          throw new Error("invalid addKeywords parameters");
        }
        checkKeyword.call(this, keyword, def);
        if (!def) {
          (0, util_1.eachItem)(keyword, (kwd) => addRule.call(this, kwd));
          return this;
        }
        keywordMetaschema.call(this, def);
        const definition = {
          ...def,
          type: (0, dataType_1.getJSONTypes)(def.type),
          schemaType: (0, dataType_1.getJSONTypes)(def.schemaType)
        };
        (0, util_1.eachItem)(keyword, definition.type.length === 0 ? (k) => addRule.call(this, k, definition) : (k) => definition.type.forEach((t) => addRule.call(this, k, definition, t)));
        return this;
      }
      getKeyword(keyword) {
        const rule = this.RULES.all[keyword];
        return typeof rule == "object" ? rule.definition : !!rule;
      }
      // Remove keyword
      removeKeyword(keyword) {
        const { RULES } = this;
        delete RULES.keywords[keyword];
        delete RULES.all[keyword];
        for (const group of RULES.rules) {
          const i = group.rules.findIndex((rule) => rule.keyword === keyword);
          if (i >= 0)
            group.rules.splice(i, 1);
        }
        return this;
      }
      // Add format
      addFormat(name, format) {
        if (typeof format == "string")
          format = new RegExp(format);
        this.formats[name] = format;
        return this;
      }
      errorsText(errors = this.errors, { separator = ", ", dataVar = "data" } = {}) {
        if (!errors || errors.length === 0)
          return "No errors";
        return errors.map((e) => `${dataVar}${e.instancePath} ${e.message}`).reduce((text, msg) => text + separator + msg);
      }
      $dataMetaSchema(metaSchema, keywordsJsonPointers) {
        const rules = this.RULES.all;
        metaSchema = JSON.parse(JSON.stringify(metaSchema));
        for (const jsonPointer of keywordsJsonPointers) {
          const segments = jsonPointer.split("/").slice(1);
          let keywords = metaSchema;
          for (const seg of segments)
            keywords = keywords[seg];
          for (const key in rules) {
            const rule = rules[key];
            if (typeof rule != "object")
              continue;
            const { $data } = rule.definition;
            const schema = keywords[key];
            if ($data && schema)
              keywords[key] = schemaOrData(schema);
          }
        }
        return metaSchema;
      }
      _removeAllSchemas(schemas, regex) {
        for (const keyRef in schemas) {
          const sch = schemas[keyRef];
          if (!regex || regex.test(keyRef)) {
            if (typeof sch == "string") {
              delete schemas[keyRef];
            } else if (sch && !sch.meta) {
              this._cache.delete(sch.schema);
              delete schemas[keyRef];
            }
          }
        }
      }
      _addSchema(schema, meta2, baseId, validateSchema = this.opts.validateSchema, addSchema = this.opts.addUsedSchema) {
        let id;
        const { schemaId } = this.opts;
        if (typeof schema == "object") {
          id = schema[schemaId];
        } else {
          if (this.opts.jtd)
            throw new Error("schema must be object");
          else if (typeof schema != "boolean")
            throw new Error("schema must be object or boolean");
        }
        let sch = this._cache.get(schema);
        if (sch !== void 0)
          return sch;
        baseId = (0, resolve_1.normalizeId)(id || baseId);
        const localRefs = resolve_1.getSchemaRefs.call(this, schema, baseId);
        sch = new compile_1.SchemaEnv({ schema, schemaId, meta: meta2, baseId, localRefs });
        this._cache.set(sch.schema, sch);
        if (addSchema && !baseId.startsWith("#")) {
          if (baseId)
            this._checkUnique(baseId);
          this.refs[baseId] = sch;
        }
        if (validateSchema)
          this.validateSchema(schema, true);
        return sch;
      }
      _checkUnique(id) {
        if (this.schemas[id] || this.refs[id]) {
          throw new Error(`schema with key or id "${id}" already exists`);
        }
      }
      _compileSchemaEnv(sch) {
        if (sch.meta)
          this._compileMetaSchema(sch);
        else
          compile_1.compileSchema.call(this, sch);
        if (!sch.validate)
          throw new Error("ajv implementation error");
        return sch.validate;
      }
      _compileMetaSchema(sch) {
        const currentOpts = this.opts;
        this.opts = this._metaOpts;
        try {
          compile_1.compileSchema.call(this, sch);
        } finally {
          this.opts = currentOpts;
        }
      }
    };
    Ajv2.ValidationError = validation_error_1.default;
    Ajv2.MissingRefError = ref_error_1.default;
    exports.default = Ajv2;
    function checkOptions(checkOpts, options, msg, log = "error") {
      for (const key in checkOpts) {
        const opt = key;
        if (opt in options)
          this.logger[log](`${msg}: option ${key}. ${checkOpts[opt]}`);
      }
    }
    function getSchEnv(keyRef) {
      keyRef = (0, resolve_1.normalizeId)(keyRef);
      return this.schemas[keyRef] || this.refs[keyRef];
    }
    function addInitialSchemas() {
      const optsSchemas = this.opts.schemas;
      if (!optsSchemas)
        return;
      if (Array.isArray(optsSchemas))
        this.addSchema(optsSchemas);
      else
        for (const key in optsSchemas)
          this.addSchema(optsSchemas[key], key);
    }
    function addInitialFormats() {
      for (const name in this.opts.formats) {
        const format = this.opts.formats[name];
        if (format)
          this.addFormat(name, format);
      }
    }
    function addInitialKeywords(defs) {
      if (Array.isArray(defs)) {
        this.addVocabulary(defs);
        return;
      }
      this.logger.warn("keywords option as map is deprecated, pass array");
      for (const keyword in defs) {
        const def = defs[keyword];
        if (!def.keyword)
          def.keyword = keyword;
        this.addKeyword(def);
      }
    }
    function getMetaSchemaOptions() {
      const metaOpts = { ...this.opts };
      for (const opt of META_IGNORE_OPTIONS)
        delete metaOpts[opt];
      return metaOpts;
    }
    var noLogs = { log() {
    }, warn() {
    }, error() {
    } };
    function getLogger(logger) {
      if (logger === false)
        return noLogs;
      if (logger === void 0)
        return console;
      if (logger.log && logger.warn && logger.error)
        return logger;
      throw new Error("logger must implement log, warn and error methods");
    }
    var KEYWORD_NAME = /^[a-z_$][a-z0-9_$:-]*$/i;
    function checkKeyword(keyword, def) {
      const { RULES } = this;
      (0, util_1.eachItem)(keyword, (kwd) => {
        if (RULES.keywords[kwd])
          throw new Error(`Keyword ${kwd} is already defined`);
        if (!KEYWORD_NAME.test(kwd))
          throw new Error(`Keyword ${kwd} has invalid name`);
      });
      if (!def)
        return;
      if (def.$data && !("code" in def || "validate" in def)) {
        throw new Error('$data keyword must have "code" or "validate" function');
      }
    }
    function addRule(keyword, definition, dataType) {
      var _a3;
      const post = definition === null || definition === void 0 ? void 0 : definition.post;
      if (dataType && post)
        throw new Error('keyword with "post" flag cannot have "type"');
      const { RULES } = this;
      let ruleGroup = post ? RULES.post : RULES.rules.find(({ type: t }) => t === dataType);
      if (!ruleGroup) {
        ruleGroup = { type: dataType, rules: [] };
        RULES.rules.push(ruleGroup);
      }
      RULES.keywords[keyword] = true;
      if (!definition)
        return;
      const rule = {
        keyword,
        definition: {
          ...definition,
          type: (0, dataType_1.getJSONTypes)(definition.type),
          schemaType: (0, dataType_1.getJSONTypes)(definition.schemaType)
        }
      };
      if (definition.before)
        addBeforeRule.call(this, ruleGroup, rule, definition.before);
      else
        ruleGroup.rules.push(rule);
      RULES.all[keyword] = rule;
      (_a3 = definition.implements) === null || _a3 === void 0 ? void 0 : _a3.forEach((kwd) => this.addKeyword(kwd));
    }
    function addBeforeRule(ruleGroup, rule, before) {
      const i = ruleGroup.rules.findIndex((_rule) => _rule.keyword === before);
      if (i >= 0) {
        ruleGroup.rules.splice(i, 0, rule);
      } else {
        ruleGroup.rules.push(rule);
        this.logger.warn(`rule ${before} is not defined`);
      }
    }
    function keywordMetaschema(def) {
      let { metaSchema } = def;
      if (metaSchema === void 0)
        return;
      if (def.$data && this.opts.$data)
        metaSchema = schemaOrData(metaSchema);
      def.validateSchema = this.compile(metaSchema, true);
    }
    var $dataRef = {
      $ref: "https://raw.githubusercontent.com/ajv-validator/ajv/master/lib/refs/data.json#"
    };
    function schemaOrData(schema) {
      return { anyOf: [schema, $dataRef] };
    }
  }
});

// mcp/node_modules/ajv/dist/vocabularies/core/id.js
var require_id = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/core/id.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var def = {
      keyword: "id",
      code() {
        throw new Error('NOT SUPPORTED: keyword "id", use "$id" for schema ID');
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/core/ref.js
var require_ref = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/core/ref.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.callRef = exports.getValidate = void 0;
    var ref_error_1 = require_ref_error();
    var code_1 = require_code2();
    var codegen_1 = require_codegen();
    var names_1 = require_names();
    var compile_1 = require_compile();
    var util_1 = require_util();
    var def = {
      keyword: "$ref",
      schemaType: "string",
      code(cxt) {
        const { gen, schema: $ref, it } = cxt;
        const { baseId, schemaEnv: env, validateName, opts, self } = it;
        const { root } = env;
        if (($ref === "#" || $ref === "#/") && baseId === root.baseId)
          return callRootRef();
        const schOrEnv = compile_1.resolveRef.call(self, root, baseId, $ref);
        if (schOrEnv === void 0)
          throw new ref_error_1.default(it.opts.uriResolver, baseId, $ref);
        if (schOrEnv instanceof compile_1.SchemaEnv)
          return callValidate(schOrEnv);
        return inlineRefSchema(schOrEnv);
        function callRootRef() {
          if (env === root)
            return callRef(cxt, validateName, env, env.$async);
          const rootName = gen.scopeValue("root", { ref: root });
          return callRef(cxt, (0, codegen_1._)`${rootName}.validate`, root, root.$async);
        }
        function callValidate(sch) {
          const v = getValidate(cxt, sch);
          callRef(cxt, v, sch, sch.$async);
        }
        function inlineRefSchema(sch) {
          const schName = gen.scopeValue("schema", opts.code.source === true ? { ref: sch, code: (0, codegen_1.stringify)(sch) } : { ref: sch });
          const valid = gen.name("valid");
          const schCxt = cxt.subschema({
            schema: sch,
            dataTypes: [],
            schemaPath: codegen_1.nil,
            topSchemaRef: schName,
            errSchemaPath: $ref
          }, valid);
          cxt.mergeEvaluated(schCxt);
          cxt.ok(valid);
        }
      }
    };
    function getValidate(cxt, sch) {
      const { gen } = cxt;
      return sch.validate ? gen.scopeValue("validate", { ref: sch.validate }) : (0, codegen_1._)`${gen.scopeValue("wrapper", { ref: sch })}.validate`;
    }
    exports.getValidate = getValidate;
    function callRef(cxt, v, sch, $async) {
      const { gen, it } = cxt;
      const { allErrors, schemaEnv: env, opts } = it;
      const passCxt = opts.passContext ? names_1.default.this : codegen_1.nil;
      if ($async)
        callAsyncRef();
      else
        callSyncRef();
      function callAsyncRef() {
        if (!env.$async)
          throw new Error("async schema referenced by sync schema");
        const valid = gen.let("valid");
        gen.try(() => {
          gen.code((0, codegen_1._)`await ${(0, code_1.callValidateCode)(cxt, v, passCxt)}`);
          addEvaluatedFrom(v);
          if (!allErrors)
            gen.assign(valid, true);
        }, (e) => {
          gen.if((0, codegen_1._)`!(${e} instanceof ${it.ValidationError})`, () => gen.throw(e));
          addErrorsFrom(e);
          if (!allErrors)
            gen.assign(valid, false);
        });
        cxt.ok(valid);
      }
      function callSyncRef() {
        cxt.result((0, code_1.callValidateCode)(cxt, v, passCxt), () => addEvaluatedFrom(v), () => addErrorsFrom(v));
      }
      function addErrorsFrom(source) {
        const errs = (0, codegen_1._)`${source}.errors`;
        gen.assign(names_1.default.vErrors, (0, codegen_1._)`${names_1.default.vErrors} === null ? ${errs} : ${names_1.default.vErrors}.concat(${errs})`);
        gen.assign(names_1.default.errors, (0, codegen_1._)`${names_1.default.vErrors}.length`);
      }
      function addEvaluatedFrom(source) {
        var _a3;
        if (!it.opts.unevaluated)
          return;
        const schEvaluated = (_a3 = sch === null || sch === void 0 ? void 0 : sch.validate) === null || _a3 === void 0 ? void 0 : _a3.evaluated;
        if (it.props !== true) {
          if (schEvaluated && !schEvaluated.dynamicProps) {
            if (schEvaluated.props !== void 0) {
              it.props = util_1.mergeEvaluated.props(gen, schEvaluated.props, it.props);
            }
          } else {
            const props = gen.var("props", (0, codegen_1._)`${source}.evaluated.props`);
            it.props = util_1.mergeEvaluated.props(gen, props, it.props, codegen_1.Name);
          }
        }
        if (it.items !== true) {
          if (schEvaluated && !schEvaluated.dynamicItems) {
            if (schEvaluated.items !== void 0) {
              it.items = util_1.mergeEvaluated.items(gen, schEvaluated.items, it.items);
            }
          } else {
            const items = gen.var("items", (0, codegen_1._)`${source}.evaluated.items`);
            it.items = util_1.mergeEvaluated.items(gen, items, it.items, codegen_1.Name);
          }
        }
      }
    }
    exports.callRef = callRef;
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/core/index.js
var require_core2 = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/core/index.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var id_1 = require_id();
    var ref_1 = require_ref();
    var core = [
      "$schema",
      "$id",
      "$defs",
      "$vocabulary",
      { keyword: "$comment" },
      "definitions",
      id_1.default,
      ref_1.default
    ];
    exports.default = core;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/limitNumber.js
var require_limitNumber = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/limitNumber.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var ops = codegen_1.operators;
    var KWDs = {
      maximum: { okStr: "<=", ok: ops.LTE, fail: ops.GT },
      minimum: { okStr: ">=", ok: ops.GTE, fail: ops.LT },
      exclusiveMaximum: { okStr: "<", ok: ops.LT, fail: ops.GTE },
      exclusiveMinimum: { okStr: ">", ok: ops.GT, fail: ops.LTE }
    };
    var error2 = {
      message: ({ keyword, schemaCode }) => (0, codegen_1.str)`must be ${KWDs[keyword].okStr} ${schemaCode}`,
      params: ({ keyword, schemaCode }) => (0, codegen_1._)`{comparison: ${KWDs[keyword].okStr}, limit: ${schemaCode}}`
    };
    var def = {
      keyword: Object.keys(KWDs),
      type: "number",
      schemaType: "number",
      $data: true,
      error: error2,
      code(cxt) {
        const { keyword, data, schemaCode } = cxt;
        cxt.fail$data((0, codegen_1._)`${data} ${KWDs[keyword].fail} ${schemaCode} || isNaN(${data})`);
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/multipleOf.js
var require_multipleOf = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/multipleOf.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var error2 = {
      message: ({ schemaCode }) => (0, codegen_1.str)`must be multiple of ${schemaCode}`,
      params: ({ schemaCode }) => (0, codegen_1._)`{multipleOf: ${schemaCode}}`
    };
    var def = {
      keyword: "multipleOf",
      type: "number",
      schemaType: "number",
      $data: true,
      error: error2,
      code(cxt) {
        const { gen, data, schemaCode, it } = cxt;
        const prec = it.opts.multipleOfPrecision;
        const res = gen.let("res");
        const invalid2 = prec ? (0, codegen_1._)`Math.abs(Math.round(${res}) - ${res}) > 1e-${prec}` : (0, codegen_1._)`${res} !== parseInt(${res})`;
        cxt.fail$data((0, codegen_1._)`(${schemaCode} === 0 || (${res} = ${data}/${schemaCode}, ${invalid2}))`);
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/runtime/ucs2length.js
var require_ucs2length = __commonJS({
  "mcp/node_modules/ajv/dist/runtime/ucs2length.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    function ucs2length(str) {
      const len = str.length;
      let length = 0;
      let pos = 0;
      let value;
      while (pos < len) {
        length++;
        value = str.charCodeAt(pos++);
        if (value >= 55296 && value <= 56319 && pos < len) {
          value = str.charCodeAt(pos);
          if ((value & 64512) === 56320)
            pos++;
        }
      }
      return length;
    }
    exports.default = ucs2length;
    ucs2length.code = 'require("ajv/dist/runtime/ucs2length").default';
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/limitLength.js
var require_limitLength = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/limitLength.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var ucs2length_1 = require_ucs2length();
    var error2 = {
      message({ keyword, schemaCode }) {
        const comp = keyword === "maxLength" ? "more" : "fewer";
        return (0, codegen_1.str)`must NOT have ${comp} than ${schemaCode} characters`;
      },
      params: ({ schemaCode }) => (0, codegen_1._)`{limit: ${schemaCode}}`
    };
    var def = {
      keyword: ["maxLength", "minLength"],
      type: "string",
      schemaType: "number",
      $data: true,
      error: error2,
      code(cxt) {
        const { keyword, data, schemaCode, it } = cxt;
        const op = keyword === "maxLength" ? codegen_1.operators.GT : codegen_1.operators.LT;
        const len = it.opts.unicode === false ? (0, codegen_1._)`${data}.length` : (0, codegen_1._)`${(0, util_1.useFunc)(cxt.gen, ucs2length_1.default)}(${data})`;
        cxt.fail$data((0, codegen_1._)`${len} ${op} ${schemaCode}`);
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/pattern.js
var require_pattern = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/pattern.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var code_1 = require_code2();
    var util_1 = require_util();
    var codegen_1 = require_codegen();
    var error2 = {
      message: ({ schemaCode }) => (0, codegen_1.str)`must match pattern "${schemaCode}"`,
      params: ({ schemaCode }) => (0, codegen_1._)`{pattern: ${schemaCode}}`
    };
    var def = {
      keyword: "pattern",
      type: "string",
      schemaType: "string",
      $data: true,
      error: error2,
      code(cxt) {
        const { gen, data, $data, schema, schemaCode, it } = cxt;
        const u = it.opts.unicodeRegExp ? "u" : "";
        if ($data) {
          const { regExp } = it.opts.code;
          const regExpCode = regExp.code === "new RegExp" ? (0, codegen_1._)`new RegExp` : (0, util_1.useFunc)(gen, regExp);
          const valid = gen.let("valid");
          gen.try(() => gen.assign(valid, (0, codegen_1._)`${regExpCode}(${schemaCode}, ${u}).test(${data})`), () => gen.assign(valid, false));
          cxt.fail$data((0, codegen_1._)`!${valid}`);
        } else {
          const regExp = (0, code_1.usePattern)(cxt, schema);
          cxt.fail$data((0, codegen_1._)`!${regExp}.test(${data})`);
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/limitProperties.js
var require_limitProperties = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/limitProperties.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var error2 = {
      message({ keyword, schemaCode }) {
        const comp = keyword === "maxProperties" ? "more" : "fewer";
        return (0, codegen_1.str)`must NOT have ${comp} than ${schemaCode} properties`;
      },
      params: ({ schemaCode }) => (0, codegen_1._)`{limit: ${schemaCode}}`
    };
    var def = {
      keyword: ["maxProperties", "minProperties"],
      type: "object",
      schemaType: "number",
      $data: true,
      error: error2,
      code(cxt) {
        const { keyword, data, schemaCode } = cxt;
        const op = keyword === "maxProperties" ? codegen_1.operators.GT : codegen_1.operators.LT;
        cxt.fail$data((0, codegen_1._)`Object.keys(${data}).length ${op} ${schemaCode}`);
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/required.js
var require_required = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/required.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var code_1 = require_code2();
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var error2 = {
      message: ({ params: { missingProperty } }) => (0, codegen_1.str)`must have required property '${missingProperty}'`,
      params: ({ params: { missingProperty } }) => (0, codegen_1._)`{missingProperty: ${missingProperty}}`
    };
    var def = {
      keyword: "required",
      type: "object",
      schemaType: "array",
      $data: true,
      error: error2,
      code(cxt) {
        const { gen, schema, schemaCode, data, $data, it } = cxt;
        const { opts } = it;
        if (!$data && schema.length === 0)
          return;
        const useLoop = schema.length >= opts.loopRequired;
        if (it.allErrors)
          allErrorsMode();
        else
          exitOnErrorMode();
        if (opts.strictRequired) {
          const props = cxt.parentSchema.properties;
          const { definedProperties } = cxt.it;
          for (const requiredKey of schema) {
            if ((props === null || props === void 0 ? void 0 : props[requiredKey]) === void 0 && !definedProperties.has(requiredKey)) {
              const schemaPath = it.schemaEnv.baseId + it.errSchemaPath;
              const msg = `required property "${requiredKey}" is not defined at "${schemaPath}" (strictRequired)`;
              (0, util_1.checkStrictMode)(it, msg, it.opts.strictRequired);
            }
          }
        }
        function allErrorsMode() {
          if (useLoop || $data) {
            cxt.block$data(codegen_1.nil, loopAllRequired);
          } else {
            for (const prop of schema) {
              (0, code_1.checkReportMissingProp)(cxt, prop);
            }
          }
        }
        function exitOnErrorMode() {
          const missing = gen.let("missing");
          if (useLoop || $data) {
            const valid = gen.let("valid", true);
            cxt.block$data(valid, () => loopUntilMissing(missing, valid));
            cxt.ok(valid);
          } else {
            gen.if((0, code_1.checkMissingProp)(cxt, schema, missing));
            (0, code_1.reportMissingProp)(cxt, missing);
            gen.else();
          }
        }
        function loopAllRequired() {
          gen.forOf("prop", schemaCode, (prop) => {
            cxt.setParams({ missingProperty: prop });
            gen.if((0, code_1.noPropertyInData)(gen, data, prop, opts.ownProperties), () => cxt.error());
          });
        }
        function loopUntilMissing(missing, valid) {
          cxt.setParams({ missingProperty: missing });
          gen.forOf(missing, schemaCode, () => {
            gen.assign(valid, (0, code_1.propertyInData)(gen, data, missing, opts.ownProperties));
            gen.if((0, codegen_1.not)(valid), () => {
              cxt.error();
              gen.break();
            });
          }, codegen_1.nil);
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/limitItems.js
var require_limitItems = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/limitItems.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var error2 = {
      message({ keyword, schemaCode }) {
        const comp = keyword === "maxItems" ? "more" : "fewer";
        return (0, codegen_1.str)`must NOT have ${comp} than ${schemaCode} items`;
      },
      params: ({ schemaCode }) => (0, codegen_1._)`{limit: ${schemaCode}}`
    };
    var def = {
      keyword: ["maxItems", "minItems"],
      type: "array",
      schemaType: "number",
      $data: true,
      error: error2,
      code(cxt) {
        const { keyword, data, schemaCode } = cxt;
        const op = keyword === "maxItems" ? codegen_1.operators.GT : codegen_1.operators.LT;
        cxt.fail$data((0, codegen_1._)`${data}.length ${op} ${schemaCode}`);
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/runtime/equal.js
var require_equal = __commonJS({
  "mcp/node_modules/ajv/dist/runtime/equal.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var equal = require_fast_deep_equal();
    equal.code = 'require("ajv/dist/runtime/equal").default';
    exports.default = equal;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/uniqueItems.js
var require_uniqueItems = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/uniqueItems.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var dataType_1 = require_dataType();
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var equal_1 = require_equal();
    var error2 = {
      message: ({ params: { i, j } }) => (0, codegen_1.str)`must NOT have duplicate items (items ## ${j} and ${i} are identical)`,
      params: ({ params: { i, j } }) => (0, codegen_1._)`{i: ${i}, j: ${j}}`
    };
    var def = {
      keyword: "uniqueItems",
      type: "array",
      schemaType: "boolean",
      $data: true,
      error: error2,
      code(cxt) {
        const { gen, data, $data, schema, parentSchema, schemaCode, it } = cxt;
        if (!$data && !schema)
          return;
        const valid = gen.let("valid");
        const itemTypes = parentSchema.items ? (0, dataType_1.getSchemaTypes)(parentSchema.items) : [];
        cxt.block$data(valid, validateUniqueItems, (0, codegen_1._)`${schemaCode} === false`);
        cxt.ok(valid);
        function validateUniqueItems() {
          const i = gen.let("i", (0, codegen_1._)`${data}.length`);
          const j = gen.let("j");
          cxt.setParams({ i, j });
          gen.assign(valid, true);
          gen.if((0, codegen_1._)`${i} > 1`, () => (canOptimize() ? loopN : loopN2)(i, j));
        }
        function canOptimize() {
          return itemTypes.length > 0 && !itemTypes.some((t) => t === "object" || t === "array");
        }
        function loopN(i, j) {
          const item = gen.name("item");
          const wrongType = (0, dataType_1.checkDataTypes)(itemTypes, item, it.opts.strictNumbers, dataType_1.DataType.Wrong);
          const indices = gen.const("indices", (0, codegen_1._)`{}`);
          gen.for((0, codegen_1._)`;${i}--;`, () => {
            gen.let(item, (0, codegen_1._)`${data}[${i}]`);
            gen.if(wrongType, (0, codegen_1._)`continue`);
            if (itemTypes.length > 1)
              gen.if((0, codegen_1._)`typeof ${item} == "string"`, (0, codegen_1._)`${item} += "_"`);
            gen.if((0, codegen_1._)`typeof ${indices}[${item}] == "number"`, () => {
              gen.assign(j, (0, codegen_1._)`${indices}[${item}]`);
              cxt.error();
              gen.assign(valid, false).break();
            }).code((0, codegen_1._)`${indices}[${item}] = ${i}`);
          });
        }
        function loopN2(i, j) {
          const eql = (0, util_1.useFunc)(gen, equal_1.default);
          const outer = gen.name("outer");
          gen.label(outer).for((0, codegen_1._)`;${i}--;`, () => gen.for((0, codegen_1._)`${j} = ${i}; ${j}--;`, () => gen.if((0, codegen_1._)`${eql}(${data}[${i}], ${data}[${j}])`, () => {
            cxt.error();
            gen.assign(valid, false).break(outer);
          })));
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/const.js
var require_const = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/const.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var equal_1 = require_equal();
    var error2 = {
      message: "must be equal to constant",
      params: ({ schemaCode }) => (0, codegen_1._)`{allowedValue: ${schemaCode}}`
    };
    var def = {
      keyword: "const",
      $data: true,
      error: error2,
      code(cxt) {
        const { gen, data, $data, schemaCode, schema } = cxt;
        if ($data || schema && typeof schema == "object") {
          cxt.fail$data((0, codegen_1._)`!${(0, util_1.useFunc)(gen, equal_1.default)}(${data}, ${schemaCode})`);
        } else {
          cxt.fail((0, codegen_1._)`${schema} !== ${data}`);
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/enum.js
var require_enum = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/enum.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var equal_1 = require_equal();
    var error2 = {
      message: "must be equal to one of the allowed values",
      params: ({ schemaCode }) => (0, codegen_1._)`{allowedValues: ${schemaCode}}`
    };
    var def = {
      keyword: "enum",
      schemaType: "array",
      $data: true,
      error: error2,
      code(cxt) {
        const { gen, data, $data, schema, schemaCode, it } = cxt;
        if (!$data && schema.length === 0)
          throw new Error("enum must have non-empty array");
        const useLoop = schema.length >= it.opts.loopEnum;
        let eql;
        const getEql = () => eql !== null && eql !== void 0 ? eql : eql = (0, util_1.useFunc)(gen, equal_1.default);
        let valid;
        if (useLoop || $data) {
          valid = gen.let("valid");
          cxt.block$data(valid, loopEnum);
        } else {
          if (!Array.isArray(schema))
            throw new Error("ajv implementation error");
          const vSchema = gen.const("vSchema", schemaCode);
          valid = (0, codegen_1.or)(...schema.map((_x, i) => equalCode(vSchema, i)));
        }
        cxt.pass(valid);
        function loopEnum() {
          gen.assign(valid, false);
          gen.forOf("v", schemaCode, (v) => gen.if((0, codegen_1._)`${getEql()}(${data}, ${v})`, () => gen.assign(valid, true).break()));
        }
        function equalCode(vSchema, i) {
          const sch = schema[i];
          return typeof sch === "object" && sch !== null ? (0, codegen_1._)`${getEql()}(${data}, ${vSchema}[${i}])` : (0, codegen_1._)`${data} === ${sch}`;
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/validation/index.js
var require_validation = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/validation/index.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var limitNumber_1 = require_limitNumber();
    var multipleOf_1 = require_multipleOf();
    var limitLength_1 = require_limitLength();
    var pattern_1 = require_pattern();
    var limitProperties_1 = require_limitProperties();
    var required_1 = require_required();
    var limitItems_1 = require_limitItems();
    var uniqueItems_1 = require_uniqueItems();
    var const_1 = require_const();
    var enum_1 = require_enum();
    var validation = [
      // number
      limitNumber_1.default,
      multipleOf_1.default,
      // string
      limitLength_1.default,
      pattern_1.default,
      // object
      limitProperties_1.default,
      required_1.default,
      // array
      limitItems_1.default,
      uniqueItems_1.default,
      // any
      { keyword: "type", schemaType: ["string", "array"] },
      { keyword: "nullable", schemaType: "boolean" },
      const_1.default,
      enum_1.default
    ];
    exports.default = validation;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/additionalItems.js
var require_additionalItems = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/additionalItems.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.validateAdditionalItems = void 0;
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var error2 = {
      message: ({ params: { len } }) => (0, codegen_1.str)`must NOT have more than ${len} items`,
      params: ({ params: { len } }) => (0, codegen_1._)`{limit: ${len}}`
    };
    var def = {
      keyword: "additionalItems",
      type: "array",
      schemaType: ["boolean", "object"],
      before: "uniqueItems",
      error: error2,
      code(cxt) {
        const { parentSchema, it } = cxt;
        const { items } = parentSchema;
        if (!Array.isArray(items)) {
          (0, util_1.checkStrictMode)(it, '"additionalItems" is ignored when "items" is not an array of schemas');
          return;
        }
        validateAdditionalItems(cxt, items);
      }
    };
    function validateAdditionalItems(cxt, items) {
      const { gen, schema, data, keyword, it } = cxt;
      it.items = true;
      const len = gen.const("len", (0, codegen_1._)`${data}.length`);
      if (schema === false) {
        cxt.setParams({ len: items.length });
        cxt.pass((0, codegen_1._)`${len} <= ${items.length}`);
      } else if (typeof schema == "object" && !(0, util_1.alwaysValidSchema)(it, schema)) {
        const valid = gen.var("valid", (0, codegen_1._)`${len} <= ${items.length}`);
        gen.if((0, codegen_1.not)(valid), () => validateItems(valid));
        cxt.ok(valid);
      }
      function validateItems(valid) {
        gen.forRange("i", items.length, len, (i) => {
          cxt.subschema({ keyword, dataProp: i, dataPropType: util_1.Type.Num }, valid);
          if (!it.allErrors)
            gen.if((0, codegen_1.not)(valid), () => gen.break());
        });
      }
    }
    exports.validateAdditionalItems = validateAdditionalItems;
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/items.js
var require_items = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/items.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.validateTuple = void 0;
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var code_1 = require_code2();
    var def = {
      keyword: "items",
      type: "array",
      schemaType: ["object", "array", "boolean"],
      before: "uniqueItems",
      code(cxt) {
        const { schema, it } = cxt;
        if (Array.isArray(schema))
          return validateTuple(cxt, "additionalItems", schema);
        it.items = true;
        if ((0, util_1.alwaysValidSchema)(it, schema))
          return;
        cxt.ok((0, code_1.validateArray)(cxt));
      }
    };
    function validateTuple(cxt, extraItems, schArr = cxt.schema) {
      const { gen, parentSchema, data, keyword, it } = cxt;
      checkStrictTuple(parentSchema);
      if (it.opts.unevaluated && schArr.length && it.items !== true) {
        it.items = util_1.mergeEvaluated.items(gen, schArr.length, it.items);
      }
      const valid = gen.name("valid");
      const len = gen.const("len", (0, codegen_1._)`${data}.length`);
      schArr.forEach((sch, i) => {
        if ((0, util_1.alwaysValidSchema)(it, sch))
          return;
        gen.if((0, codegen_1._)`${len} > ${i}`, () => cxt.subschema({
          keyword,
          schemaProp: i,
          dataProp: i
        }, valid));
        cxt.ok(valid);
      });
      function checkStrictTuple(sch) {
        const { opts, errSchemaPath } = it;
        const l = schArr.length;
        const fullTuple = l === sch.minItems && (l === sch.maxItems || sch[extraItems] === false);
        if (opts.strictTuples && !fullTuple) {
          const msg = `"${keyword}" is ${l}-tuple, but minItems or maxItems/${extraItems} are not specified or different at path "${errSchemaPath}"`;
          (0, util_1.checkStrictMode)(it, msg, opts.strictTuples);
        }
      }
    }
    exports.validateTuple = validateTuple;
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/prefixItems.js
var require_prefixItems = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/prefixItems.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var items_1 = require_items();
    var def = {
      keyword: "prefixItems",
      type: "array",
      schemaType: ["array"],
      before: "uniqueItems",
      code: (cxt) => (0, items_1.validateTuple)(cxt, "items")
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/items2020.js
var require_items2020 = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/items2020.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var code_1 = require_code2();
    var additionalItems_1 = require_additionalItems();
    var error2 = {
      message: ({ params: { len } }) => (0, codegen_1.str)`must NOT have more than ${len} items`,
      params: ({ params: { len } }) => (0, codegen_1._)`{limit: ${len}}`
    };
    var def = {
      keyword: "items",
      type: "array",
      schemaType: ["object", "boolean"],
      before: "uniqueItems",
      error: error2,
      code(cxt) {
        const { schema, parentSchema, it } = cxt;
        const { prefixItems } = parentSchema;
        it.items = true;
        if ((0, util_1.alwaysValidSchema)(it, schema))
          return;
        if (prefixItems)
          (0, additionalItems_1.validateAdditionalItems)(cxt, prefixItems);
        else
          cxt.ok((0, code_1.validateArray)(cxt));
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/contains.js
var require_contains = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/contains.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var error2 = {
      message: ({ params: { min, max } }) => max === void 0 ? (0, codegen_1.str)`must contain at least ${min} valid item(s)` : (0, codegen_1.str)`must contain at least ${min} and no more than ${max} valid item(s)`,
      params: ({ params: { min, max } }) => max === void 0 ? (0, codegen_1._)`{minContains: ${min}}` : (0, codegen_1._)`{minContains: ${min}, maxContains: ${max}}`
    };
    var def = {
      keyword: "contains",
      type: "array",
      schemaType: ["object", "boolean"],
      before: "uniqueItems",
      trackErrors: true,
      error: error2,
      code(cxt) {
        const { gen, schema, parentSchema, data, it } = cxt;
        let min;
        let max;
        const { minContains, maxContains } = parentSchema;
        if (it.opts.next) {
          min = minContains === void 0 ? 1 : minContains;
          max = maxContains;
        } else {
          min = 1;
        }
        const len = gen.const("len", (0, codegen_1._)`${data}.length`);
        cxt.setParams({ min, max });
        if (max === void 0 && min === 0) {
          (0, util_1.checkStrictMode)(it, `"minContains" == 0 without "maxContains": "contains" keyword ignored`);
          return;
        }
        if (max !== void 0 && min > max) {
          (0, util_1.checkStrictMode)(it, `"minContains" > "maxContains" is always invalid`);
          cxt.fail();
          return;
        }
        if ((0, util_1.alwaysValidSchema)(it, schema)) {
          let cond = (0, codegen_1._)`${len} >= ${min}`;
          if (max !== void 0)
            cond = (0, codegen_1._)`${cond} && ${len} <= ${max}`;
          cxt.pass(cond);
          return;
        }
        it.items = true;
        const valid = gen.name("valid");
        if (max === void 0 && min === 1) {
          validateItems(valid, () => gen.if(valid, () => gen.break()));
        } else if (min === 0) {
          gen.let(valid, true);
          if (max !== void 0)
            gen.if((0, codegen_1._)`${data}.length > 0`, validateItemsWithCount);
        } else {
          gen.let(valid, false);
          validateItemsWithCount();
        }
        cxt.result(valid, () => cxt.reset());
        function validateItemsWithCount() {
          const schValid = gen.name("_valid");
          const count = gen.let("count", 0);
          validateItems(schValid, () => gen.if(schValid, () => checkLimits(count)));
        }
        function validateItems(_valid, block) {
          gen.forRange("i", 0, len, (i) => {
            cxt.subschema({
              keyword: "contains",
              dataProp: i,
              dataPropType: util_1.Type.Num,
              compositeRule: true
            }, _valid);
            block();
          });
        }
        function checkLimits(count) {
          gen.code((0, codegen_1._)`${count}++`);
          if (max === void 0) {
            gen.if((0, codegen_1._)`${count} >= ${min}`, () => gen.assign(valid, true).break());
          } else {
            gen.if((0, codegen_1._)`${count} > ${max}`, () => gen.assign(valid, false).break());
            if (min === 1)
              gen.assign(valid, true);
            else
              gen.if((0, codegen_1._)`${count} >= ${min}`, () => gen.assign(valid, true));
          }
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/dependencies.js
var require_dependencies = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/dependencies.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.validateSchemaDeps = exports.validatePropertyDeps = exports.error = void 0;
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var code_1 = require_code2();
    exports.error = {
      message: ({ params: { property, depsCount, deps } }) => {
        const property_ies = depsCount === 1 ? "property" : "properties";
        return (0, codegen_1.str)`must have ${property_ies} ${deps} when property ${property} is present`;
      },
      params: ({ params: { property, depsCount, deps, missingProperty } }) => (0, codegen_1._)`{property: ${property},
    missingProperty: ${missingProperty},
    depsCount: ${depsCount},
    deps: ${deps}}`
      // TODO change to reference
    };
    var def = {
      keyword: "dependencies",
      type: "object",
      schemaType: "object",
      error: exports.error,
      code(cxt) {
        const [propDeps, schDeps] = splitDependencies(cxt);
        validatePropertyDeps(cxt, propDeps);
        validateSchemaDeps(cxt, schDeps);
      }
    };
    function splitDependencies({ schema }) {
      const propertyDeps = {};
      const schemaDeps = {};
      for (const key in schema) {
        if (key === "__proto__")
          continue;
        const deps = Array.isArray(schema[key]) ? propertyDeps : schemaDeps;
        deps[key] = schema[key];
      }
      return [propertyDeps, schemaDeps];
    }
    function validatePropertyDeps(cxt, propertyDeps = cxt.schema) {
      const { gen, data, it } = cxt;
      if (Object.keys(propertyDeps).length === 0)
        return;
      const missing = gen.let("missing");
      for (const prop in propertyDeps) {
        const deps = propertyDeps[prop];
        if (deps.length === 0)
          continue;
        const hasProperty = (0, code_1.propertyInData)(gen, data, prop, it.opts.ownProperties);
        cxt.setParams({
          property: prop,
          depsCount: deps.length,
          deps: deps.join(", ")
        });
        if (it.allErrors) {
          gen.if(hasProperty, () => {
            for (const depProp of deps) {
              (0, code_1.checkReportMissingProp)(cxt, depProp);
            }
          });
        } else {
          gen.if((0, codegen_1._)`${hasProperty} && (${(0, code_1.checkMissingProp)(cxt, deps, missing)})`);
          (0, code_1.reportMissingProp)(cxt, missing);
          gen.else();
        }
      }
    }
    exports.validatePropertyDeps = validatePropertyDeps;
    function validateSchemaDeps(cxt, schemaDeps = cxt.schema) {
      const { gen, data, keyword, it } = cxt;
      const valid = gen.name("valid");
      for (const prop in schemaDeps) {
        if ((0, util_1.alwaysValidSchema)(it, schemaDeps[prop]))
          continue;
        gen.if(
          (0, code_1.propertyInData)(gen, data, prop, it.opts.ownProperties),
          () => {
            const schCxt = cxt.subschema({ keyword, schemaProp: prop }, valid);
            cxt.mergeValidEvaluated(schCxt, valid);
          },
          () => gen.var(valid, true)
          // TODO var
        );
        cxt.ok(valid);
      }
    }
    exports.validateSchemaDeps = validateSchemaDeps;
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/propertyNames.js
var require_propertyNames = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/propertyNames.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var error2 = {
      message: "property name must be valid",
      params: ({ params }) => (0, codegen_1._)`{propertyName: ${params.propertyName}}`
    };
    var def = {
      keyword: "propertyNames",
      type: "object",
      schemaType: ["object", "boolean"],
      error: error2,
      code(cxt) {
        const { gen, schema, data, it } = cxt;
        if ((0, util_1.alwaysValidSchema)(it, schema))
          return;
        const valid = gen.name("valid");
        gen.forIn("key", data, (key) => {
          cxt.setParams({ propertyName: key });
          cxt.subschema({
            keyword: "propertyNames",
            data: key,
            dataTypes: ["string"],
            propertyName: key,
            compositeRule: true
          }, valid);
          gen.if((0, codegen_1.not)(valid), () => {
            cxt.error(true);
            if (!it.allErrors)
              gen.break();
          });
        });
        cxt.ok(valid);
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/additionalProperties.js
var require_additionalProperties = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/additionalProperties.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var code_1 = require_code2();
    var codegen_1 = require_codegen();
    var names_1 = require_names();
    var util_1 = require_util();
    var error2 = {
      message: "must NOT have additional properties",
      params: ({ params }) => (0, codegen_1._)`{additionalProperty: ${params.additionalProperty}}`
    };
    var def = {
      keyword: "additionalProperties",
      type: ["object"],
      schemaType: ["boolean", "object"],
      allowUndefined: true,
      trackErrors: true,
      error: error2,
      code(cxt) {
        const { gen, schema, parentSchema, data, errsCount, it } = cxt;
        if (!errsCount)
          throw new Error("ajv implementation error");
        const { allErrors, opts } = it;
        it.props = true;
        if (opts.removeAdditional !== "all" && (0, util_1.alwaysValidSchema)(it, schema))
          return;
        const props = (0, code_1.allSchemaProperties)(parentSchema.properties);
        const patProps = (0, code_1.allSchemaProperties)(parentSchema.patternProperties);
        checkAdditionalProperties();
        cxt.ok((0, codegen_1._)`${errsCount} === ${names_1.default.errors}`);
        function checkAdditionalProperties() {
          gen.forIn("key", data, (key) => {
            if (!props.length && !patProps.length)
              additionalPropertyCode(key);
            else
              gen.if(isAdditional(key), () => additionalPropertyCode(key));
          });
        }
        function isAdditional(key) {
          let definedProp;
          if (props.length > 8) {
            const propsSchema = (0, util_1.schemaRefOrVal)(it, parentSchema.properties, "properties");
            definedProp = (0, code_1.isOwnProperty)(gen, propsSchema, key);
          } else if (props.length) {
            definedProp = (0, codegen_1.or)(...props.map((p) => (0, codegen_1._)`${key} === ${p}`));
          } else {
            definedProp = codegen_1.nil;
          }
          if (patProps.length) {
            definedProp = (0, codegen_1.or)(definedProp, ...patProps.map((p) => (0, codegen_1._)`${(0, code_1.usePattern)(cxt, p)}.test(${key})`));
          }
          return (0, codegen_1.not)(definedProp);
        }
        function deleteAdditional(key) {
          gen.code((0, codegen_1._)`delete ${data}[${key}]`);
        }
        function additionalPropertyCode(key) {
          if (opts.removeAdditional === "all" || opts.removeAdditional && schema === false) {
            deleteAdditional(key);
            return;
          }
          if (schema === false) {
            cxt.setParams({ additionalProperty: key });
            cxt.error();
            if (!allErrors)
              gen.break();
            return;
          }
          if (typeof schema == "object" && !(0, util_1.alwaysValidSchema)(it, schema)) {
            const valid = gen.name("valid");
            if (opts.removeAdditional === "failing") {
              applyAdditionalSchema(key, valid, false);
              gen.if((0, codegen_1.not)(valid), () => {
                cxt.reset();
                deleteAdditional(key);
              });
            } else {
              applyAdditionalSchema(key, valid);
              if (!allErrors)
                gen.if((0, codegen_1.not)(valid), () => gen.break());
            }
          }
        }
        function applyAdditionalSchema(key, valid, errors) {
          const subschema = {
            keyword: "additionalProperties",
            dataProp: key,
            dataPropType: util_1.Type.Str
          };
          if (errors === false) {
            Object.assign(subschema, {
              compositeRule: true,
              createErrors: false,
              allErrors: false
            });
          }
          cxt.subschema(subschema, valid);
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/properties.js
var require_properties = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/properties.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var validate_1 = require_validate();
    var code_1 = require_code2();
    var util_1 = require_util();
    var additionalProperties_1 = require_additionalProperties();
    var def = {
      keyword: "properties",
      type: "object",
      schemaType: "object",
      code(cxt) {
        const { gen, schema, parentSchema, data, it } = cxt;
        if (it.opts.removeAdditional === "all" && parentSchema.additionalProperties === void 0) {
          additionalProperties_1.default.code(new validate_1.KeywordCxt(it, additionalProperties_1.default, "additionalProperties"));
        }
        const allProps = (0, code_1.allSchemaProperties)(schema);
        for (const prop of allProps) {
          it.definedProperties.add(prop);
        }
        if (it.opts.unevaluated && allProps.length && it.props !== true) {
          it.props = util_1.mergeEvaluated.props(gen, (0, util_1.toHash)(allProps), it.props);
        }
        const properties = allProps.filter((p) => !(0, util_1.alwaysValidSchema)(it, schema[p]));
        if (properties.length === 0)
          return;
        const valid = gen.name("valid");
        for (const prop of properties) {
          if (hasDefault(prop)) {
            applyPropertySchema(prop);
          } else {
            gen.if((0, code_1.propertyInData)(gen, data, prop, it.opts.ownProperties));
            applyPropertySchema(prop);
            if (!it.allErrors)
              gen.else().var(valid, true);
            gen.endIf();
          }
          cxt.it.definedProperties.add(prop);
          cxt.ok(valid);
        }
        function hasDefault(prop) {
          return it.opts.useDefaults && !it.compositeRule && schema[prop].default !== void 0;
        }
        function applyPropertySchema(prop) {
          cxt.subschema({
            keyword: "properties",
            schemaProp: prop,
            dataProp: prop
          }, valid);
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/patternProperties.js
var require_patternProperties = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/patternProperties.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var code_1 = require_code2();
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var util_2 = require_util();
    var def = {
      keyword: "patternProperties",
      type: "object",
      schemaType: "object",
      code(cxt) {
        const { gen, schema, data, parentSchema, it } = cxt;
        const { opts } = it;
        const patterns = (0, code_1.allSchemaProperties)(schema);
        const alwaysValidPatterns = patterns.filter((p) => (0, util_1.alwaysValidSchema)(it, schema[p]));
        if (patterns.length === 0 || alwaysValidPatterns.length === patterns.length && (!it.opts.unevaluated || it.props === true)) {
          return;
        }
        const checkProperties = opts.strictSchema && !opts.allowMatchingProperties && parentSchema.properties;
        const valid = gen.name("valid");
        if (it.props !== true && !(it.props instanceof codegen_1.Name)) {
          it.props = (0, util_2.evaluatedPropsToName)(gen, it.props);
        }
        const { props } = it;
        validatePatternProperties();
        function validatePatternProperties() {
          for (const pat of patterns) {
            if (checkProperties)
              checkMatchingProperties(pat);
            if (it.allErrors) {
              validateProperties(pat);
            } else {
              gen.var(valid, true);
              validateProperties(pat);
              gen.if(valid);
            }
          }
        }
        function checkMatchingProperties(pat) {
          for (const prop in checkProperties) {
            if (new RegExp(pat).test(prop)) {
              (0, util_1.checkStrictMode)(it, `property ${prop} matches pattern ${pat} (use allowMatchingProperties)`);
            }
          }
        }
        function validateProperties(pat) {
          gen.forIn("key", data, (key) => {
            gen.if((0, codegen_1._)`${(0, code_1.usePattern)(cxt, pat)}.test(${key})`, () => {
              const alwaysValid = alwaysValidPatterns.includes(pat);
              if (!alwaysValid) {
                cxt.subschema({
                  keyword: "patternProperties",
                  schemaProp: pat,
                  dataProp: key,
                  dataPropType: util_2.Type.Str
                }, valid);
              }
              if (it.opts.unevaluated && props !== true) {
                gen.assign((0, codegen_1._)`${props}[${key}]`, true);
              } else if (!alwaysValid && !it.allErrors) {
                gen.if((0, codegen_1.not)(valid), () => gen.break());
              }
            });
          });
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/not.js
var require_not = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/not.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var util_1 = require_util();
    var def = {
      keyword: "not",
      schemaType: ["object", "boolean"],
      trackErrors: true,
      code(cxt) {
        const { gen, schema, it } = cxt;
        if ((0, util_1.alwaysValidSchema)(it, schema)) {
          cxt.fail();
          return;
        }
        const valid = gen.name("valid");
        cxt.subschema({
          keyword: "not",
          compositeRule: true,
          createErrors: false,
          allErrors: false
        }, valid);
        cxt.failResult(valid, () => cxt.reset(), () => cxt.error());
      },
      error: { message: "must NOT be valid" }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/anyOf.js
var require_anyOf = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/anyOf.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var code_1 = require_code2();
    var def = {
      keyword: "anyOf",
      schemaType: "array",
      trackErrors: true,
      code: code_1.validateUnion,
      error: { message: "must match a schema in anyOf" }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/oneOf.js
var require_oneOf = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/oneOf.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var error2 = {
      message: "must match exactly one schema in oneOf",
      params: ({ params }) => (0, codegen_1._)`{passingSchemas: ${params.passing}}`
    };
    var def = {
      keyword: "oneOf",
      schemaType: "array",
      trackErrors: true,
      error: error2,
      code(cxt) {
        const { gen, schema, parentSchema, it } = cxt;
        if (!Array.isArray(schema))
          throw new Error("ajv implementation error");
        if (it.opts.discriminator && parentSchema.discriminator)
          return;
        const schArr = schema;
        const valid = gen.let("valid", false);
        const passing = gen.let("passing", null);
        const schValid = gen.name("_valid");
        cxt.setParams({ passing });
        gen.block(validateOneOf);
        cxt.result(valid, () => cxt.reset(), () => cxt.error(true));
        function validateOneOf() {
          schArr.forEach((sch, i) => {
            let schCxt;
            if ((0, util_1.alwaysValidSchema)(it, sch)) {
              gen.var(schValid, true);
            } else {
              schCxt = cxt.subschema({
                keyword: "oneOf",
                schemaProp: i,
                compositeRule: true
              }, schValid);
            }
            if (i > 0) {
              gen.if((0, codegen_1._)`${schValid} && ${valid}`).assign(valid, false).assign(passing, (0, codegen_1._)`[${passing}, ${i}]`).else();
            }
            gen.if(schValid, () => {
              gen.assign(valid, true);
              gen.assign(passing, i);
              if (schCxt)
                cxt.mergeEvaluated(schCxt, codegen_1.Name);
            });
          });
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/allOf.js
var require_allOf = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/allOf.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var util_1 = require_util();
    var def = {
      keyword: "allOf",
      schemaType: "array",
      code(cxt) {
        const { gen, schema, it } = cxt;
        if (!Array.isArray(schema))
          throw new Error("ajv implementation error");
        const valid = gen.name("valid");
        schema.forEach((sch, i) => {
          if ((0, util_1.alwaysValidSchema)(it, sch))
            return;
          const schCxt = cxt.subschema({ keyword: "allOf", schemaProp: i }, valid);
          cxt.ok(valid);
          cxt.mergeEvaluated(schCxt);
        });
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/if.js
var require_if = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/if.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var util_1 = require_util();
    var error2 = {
      message: ({ params }) => (0, codegen_1.str)`must match "${params.ifClause}" schema`,
      params: ({ params }) => (0, codegen_1._)`{failingKeyword: ${params.ifClause}}`
    };
    var def = {
      keyword: "if",
      schemaType: ["object", "boolean"],
      trackErrors: true,
      error: error2,
      code(cxt) {
        const { gen, parentSchema, it } = cxt;
        if (parentSchema.then === void 0 && parentSchema.else === void 0) {
          (0, util_1.checkStrictMode)(it, '"if" without "then" and "else" is ignored');
        }
        const hasThen = hasSchema(it, "then");
        const hasElse = hasSchema(it, "else");
        if (!hasThen && !hasElse)
          return;
        const valid = gen.let("valid", true);
        const schValid = gen.name("_valid");
        validateIf();
        cxt.reset();
        if (hasThen && hasElse) {
          const ifClause = gen.let("ifClause");
          cxt.setParams({ ifClause });
          gen.if(schValid, validateClause("then", ifClause), validateClause("else", ifClause));
        } else if (hasThen) {
          gen.if(schValid, validateClause("then"));
        } else {
          gen.if((0, codegen_1.not)(schValid), validateClause("else"));
        }
        cxt.pass(valid, () => cxt.error(true));
        function validateIf() {
          const schCxt = cxt.subschema({
            keyword: "if",
            compositeRule: true,
            createErrors: false,
            allErrors: false
          }, schValid);
          cxt.mergeEvaluated(schCxt);
        }
        function validateClause(keyword, ifClause) {
          return () => {
            const schCxt = cxt.subschema({ keyword }, schValid);
            gen.assign(valid, schValid);
            cxt.mergeValidEvaluated(schCxt, valid);
            if (ifClause)
              gen.assign(ifClause, (0, codegen_1._)`${keyword}`);
            else
              cxt.setParams({ ifClause: keyword });
          };
        }
      }
    };
    function hasSchema(it, keyword) {
      const schema = it.schema[keyword];
      return schema !== void 0 && !(0, util_1.alwaysValidSchema)(it, schema);
    }
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/thenElse.js
var require_thenElse = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/thenElse.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var util_1 = require_util();
    var def = {
      keyword: ["then", "else"],
      schemaType: ["object", "boolean"],
      code({ keyword, parentSchema, it }) {
        if (parentSchema.if === void 0)
          (0, util_1.checkStrictMode)(it, `"${keyword}" without "if" is ignored`);
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/applicator/index.js
var require_applicator = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/applicator/index.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var additionalItems_1 = require_additionalItems();
    var prefixItems_1 = require_prefixItems();
    var items_1 = require_items();
    var items2020_1 = require_items2020();
    var contains_1 = require_contains();
    var dependencies_1 = require_dependencies();
    var propertyNames_1 = require_propertyNames();
    var additionalProperties_1 = require_additionalProperties();
    var properties_1 = require_properties();
    var patternProperties_1 = require_patternProperties();
    var not_1 = require_not();
    var anyOf_1 = require_anyOf();
    var oneOf_1 = require_oneOf();
    var allOf_1 = require_allOf();
    var if_1 = require_if();
    var thenElse_1 = require_thenElse();
    function getApplicator(draft2020 = false) {
      const applicator = [
        // any
        not_1.default,
        anyOf_1.default,
        oneOf_1.default,
        allOf_1.default,
        if_1.default,
        thenElse_1.default,
        // object
        propertyNames_1.default,
        additionalProperties_1.default,
        dependencies_1.default,
        properties_1.default,
        patternProperties_1.default
      ];
      if (draft2020)
        applicator.push(prefixItems_1.default, items2020_1.default);
      else
        applicator.push(additionalItems_1.default, items_1.default);
      applicator.push(contains_1.default);
      return applicator;
    }
    exports.default = getApplicator;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/format/format.js
var require_format = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/format/format.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var error2 = {
      message: ({ schemaCode }) => (0, codegen_1.str)`must match format "${schemaCode}"`,
      params: ({ schemaCode }) => (0, codegen_1._)`{format: ${schemaCode}}`
    };
    var def = {
      keyword: "format",
      type: ["number", "string"],
      schemaType: "string",
      $data: true,
      error: error2,
      code(cxt, ruleType) {
        const { gen, data, $data, schema, schemaCode, it } = cxt;
        const { opts, errSchemaPath, schemaEnv, self } = it;
        if (!opts.validateFormats)
          return;
        if ($data)
          validate$DataFormat();
        else
          validateFormat();
        function validate$DataFormat() {
          const fmts = gen.scopeValue("formats", {
            ref: self.formats,
            code: opts.code.formats
          });
          const fDef = gen.const("fDef", (0, codegen_1._)`${fmts}[${schemaCode}]`);
          const fType = gen.let("fType");
          const format = gen.let("format");
          gen.if((0, codegen_1._)`typeof ${fDef} == "object" && !(${fDef} instanceof RegExp)`, () => gen.assign(fType, (0, codegen_1._)`${fDef}.type || "string"`).assign(format, (0, codegen_1._)`${fDef}.validate`), () => gen.assign(fType, (0, codegen_1._)`"string"`).assign(format, fDef));
          cxt.fail$data((0, codegen_1.or)(unknownFmt(), invalidFmt()));
          function unknownFmt() {
            if (opts.strictSchema === false)
              return codegen_1.nil;
            return (0, codegen_1._)`${schemaCode} && !${format}`;
          }
          function invalidFmt() {
            const callFormat = schemaEnv.$async ? (0, codegen_1._)`(${fDef}.async ? await ${format}(${data}) : ${format}(${data}))` : (0, codegen_1._)`${format}(${data})`;
            const validData = (0, codegen_1._)`(typeof ${format} == "function" ? ${callFormat} : ${format}.test(${data}))`;
            return (0, codegen_1._)`${format} && ${format} !== true && ${fType} === ${ruleType} && !${validData}`;
          }
        }
        function validateFormat() {
          const formatDef = self.formats[schema];
          if (!formatDef) {
            unknownFormat();
            return;
          }
          if (formatDef === true)
            return;
          const [fmtType, format, fmtRef] = getFormat(formatDef);
          if (fmtType === ruleType)
            cxt.pass(validCondition());
          function unknownFormat() {
            if (opts.strictSchema === false) {
              self.logger.warn(unknownMsg());
              return;
            }
            throw new Error(unknownMsg());
            function unknownMsg() {
              return `unknown format "${schema}" ignored in schema at path "${errSchemaPath}"`;
            }
          }
          function getFormat(fmtDef) {
            const code = fmtDef instanceof RegExp ? (0, codegen_1.regexpCode)(fmtDef) : opts.code.formats ? (0, codegen_1._)`${opts.code.formats}${(0, codegen_1.getProperty)(schema)}` : void 0;
            const fmt = gen.scopeValue("formats", { key: schema, ref: fmtDef, code });
            if (typeof fmtDef == "object" && !(fmtDef instanceof RegExp)) {
              return [fmtDef.type || "string", fmtDef.validate, (0, codegen_1._)`${fmt}.validate`];
            }
            return ["string", fmtDef, fmt];
          }
          function validCondition() {
            if (typeof formatDef == "object" && !(formatDef instanceof RegExp) && formatDef.async) {
              if (!schemaEnv.$async)
                throw new Error("async format in sync schema");
              return (0, codegen_1._)`await ${fmtRef}(${data})`;
            }
            return typeof format == "function" ? (0, codegen_1._)`${fmtRef}(${data})` : (0, codegen_1._)`${fmtRef}.test(${data})`;
          }
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/format/index.js
var require_format2 = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/format/index.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var format_1 = require_format();
    var format = [format_1.default];
    exports.default = format;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/metadata.js
var require_metadata = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/metadata.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.contentVocabulary = exports.metadataVocabulary = void 0;
    exports.metadataVocabulary = [
      "title",
      "description",
      "default",
      "deprecated",
      "readOnly",
      "writeOnly",
      "examples"
    ];
    exports.contentVocabulary = [
      "contentMediaType",
      "contentEncoding",
      "contentSchema"
    ];
  }
});

// mcp/node_modules/ajv/dist/vocabularies/draft7.js
var require_draft7 = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/draft7.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var core_1 = require_core2();
    var validation_1 = require_validation();
    var applicator_1 = require_applicator();
    var format_1 = require_format2();
    var metadata_1 = require_metadata();
    var draft7Vocabularies = [
      core_1.default,
      validation_1.default,
      (0, applicator_1.default)(),
      format_1.default,
      metadata_1.metadataVocabulary,
      metadata_1.contentVocabulary
    ];
    exports.default = draft7Vocabularies;
  }
});

// mcp/node_modules/ajv/dist/vocabularies/discriminator/types.js
var require_types = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/discriminator/types.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.DiscrError = void 0;
    var DiscrError;
    (function(DiscrError2) {
      DiscrError2["Tag"] = "tag";
      DiscrError2["Mapping"] = "mapping";
    })(DiscrError || (exports.DiscrError = DiscrError = {}));
  }
});

// mcp/node_modules/ajv/dist/vocabularies/discriminator/index.js
var require_discriminator = __commonJS({
  "mcp/node_modules/ajv/dist/vocabularies/discriminator/index.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var codegen_1 = require_codegen();
    var types_1 = require_types();
    var compile_1 = require_compile();
    var ref_error_1 = require_ref_error();
    var util_1 = require_util();
    var error2 = {
      message: ({ params: { discrError, tagName } }) => discrError === types_1.DiscrError.Tag ? `tag "${tagName}" must be string` : `value of tag "${tagName}" must be in oneOf`,
      params: ({ params: { discrError, tag, tagName } }) => (0, codegen_1._)`{error: ${discrError}, tag: ${tagName}, tagValue: ${tag}}`
    };
    var def = {
      keyword: "discriminator",
      type: "object",
      schemaType: "object",
      error: error2,
      code(cxt) {
        const { gen, data, schema, parentSchema, it } = cxt;
        const { oneOf } = parentSchema;
        if (!it.opts.discriminator) {
          throw new Error("discriminator: requires discriminator option");
        }
        const tagName = schema.propertyName;
        if (typeof tagName != "string")
          throw new Error("discriminator: requires propertyName");
        if (schema.mapping)
          throw new Error("discriminator: mapping is not supported");
        if (!oneOf)
          throw new Error("discriminator: requires oneOf keyword");
        const valid = gen.let("valid", false);
        const tag = gen.const("tag", (0, codegen_1._)`${data}${(0, codegen_1.getProperty)(tagName)}`);
        gen.if((0, codegen_1._)`typeof ${tag} == "string"`, () => validateMapping(), () => cxt.error(false, { discrError: types_1.DiscrError.Tag, tag, tagName }));
        cxt.ok(valid);
        function validateMapping() {
          const mapping = getMapping();
          gen.if(false);
          for (const tagValue in mapping) {
            gen.elseIf((0, codegen_1._)`${tag} === ${tagValue}`);
            gen.assign(valid, applyTagSchema(mapping[tagValue]));
          }
          gen.else();
          cxt.error(false, { discrError: types_1.DiscrError.Mapping, tag, tagName });
          gen.endIf();
        }
        function applyTagSchema(schemaProp) {
          const _valid = gen.name("valid");
          const schCxt = cxt.subschema({ keyword: "oneOf", schemaProp }, _valid);
          cxt.mergeEvaluated(schCxt, codegen_1.Name);
          return _valid;
        }
        function getMapping() {
          var _a3;
          const oneOfMapping = {};
          const topRequired = hasRequired(parentSchema);
          let tagRequired = true;
          for (let i = 0; i < oneOf.length; i++) {
            let sch = oneOf[i];
            if ((sch === null || sch === void 0 ? void 0 : sch.$ref) && !(0, util_1.schemaHasRulesButRef)(sch, it.self.RULES)) {
              const ref = sch.$ref;
              sch = compile_1.resolveRef.call(it.self, it.schemaEnv.root, it.baseId, ref);
              if (sch instanceof compile_1.SchemaEnv)
                sch = sch.schema;
              if (sch === void 0)
                throw new ref_error_1.default(it.opts.uriResolver, it.baseId, ref);
            }
            const propSch = (_a3 = sch === null || sch === void 0 ? void 0 : sch.properties) === null || _a3 === void 0 ? void 0 : _a3[tagName];
            if (typeof propSch != "object") {
              throw new Error(`discriminator: oneOf subschemas (or referenced schemas) must have "properties/${tagName}"`);
            }
            tagRequired = tagRequired && (topRequired || hasRequired(sch));
            addMappings(propSch, i);
          }
          if (!tagRequired)
            throw new Error(`discriminator: "${tagName}" must be required`);
          return oneOfMapping;
          function hasRequired({ required: required2 }) {
            return Array.isArray(required2) && required2.includes(tagName);
          }
          function addMappings(sch, i) {
            if (sch.const) {
              addMapping(sch.const, i);
            } else if (sch.enum) {
              for (const tagValue of sch.enum) {
                addMapping(tagValue, i);
              }
            } else {
              throw new Error(`discriminator: "properties/${tagName}" must have "const" or "enum"`);
            }
          }
          function addMapping(tagValue, i) {
            if (typeof tagValue != "string" || tagValue in oneOfMapping) {
              throw new Error(`discriminator: "${tagName}" values must be unique strings`);
            }
            oneOfMapping[tagValue] = i;
          }
        }
      }
    };
    exports.default = def;
  }
});

// mcp/node_modules/ajv/dist/refs/json-schema-draft-07.json
var require_json_schema_draft_07 = __commonJS({
  "mcp/node_modules/ajv/dist/refs/json-schema-draft-07.json"(exports, module) {
    module.exports = {
      $schema: "http://json-schema.org/draft-07/schema#",
      $id: "http://json-schema.org/draft-07/schema#",
      title: "Core schema meta-schema",
      definitions: {
        schemaArray: {
          type: "array",
          minItems: 1,
          items: { $ref: "#" }
        },
        nonNegativeInteger: {
          type: "integer",
          minimum: 0
        },
        nonNegativeIntegerDefault0: {
          allOf: [{ $ref: "#/definitions/nonNegativeInteger" }, { default: 0 }]
        },
        simpleTypes: {
          enum: ["array", "boolean", "integer", "null", "number", "object", "string"]
        },
        stringArray: {
          type: "array",
          items: { type: "string" },
          uniqueItems: true,
          default: []
        }
      },
      type: ["object", "boolean"],
      properties: {
        $id: {
          type: "string",
          format: "uri-reference"
        },
        $schema: {
          type: "string",
          format: "uri"
        },
        $ref: {
          type: "string",
          format: "uri-reference"
        },
        $comment: {
          type: "string"
        },
        title: {
          type: "string"
        },
        description: {
          type: "string"
        },
        default: true,
        readOnly: {
          type: "boolean",
          default: false
        },
        examples: {
          type: "array",
          items: true
        },
        multipleOf: {
          type: "number",
          exclusiveMinimum: 0
        },
        maximum: {
          type: "number"
        },
        exclusiveMaximum: {
          type: "number"
        },
        minimum: {
          type: "number"
        },
        exclusiveMinimum: {
          type: "number"
        },
        maxLength: { $ref: "#/definitions/nonNegativeInteger" },
        minLength: { $ref: "#/definitions/nonNegativeIntegerDefault0" },
        pattern: {
          type: "string",
          format: "regex"
        },
        additionalItems: { $ref: "#" },
        items: {
          anyOf: [{ $ref: "#" }, { $ref: "#/definitions/schemaArray" }],
          default: true
        },
        maxItems: { $ref: "#/definitions/nonNegativeInteger" },
        minItems: { $ref: "#/definitions/nonNegativeIntegerDefault0" },
        uniqueItems: {
          type: "boolean",
          default: false
        },
        contains: { $ref: "#" },
        maxProperties: { $ref: "#/definitions/nonNegativeInteger" },
        minProperties: { $ref: "#/definitions/nonNegativeIntegerDefault0" },
        required: { $ref: "#/definitions/stringArray" },
        additionalProperties: { $ref: "#" },
        definitions: {
          type: "object",
          additionalProperties: { $ref: "#" },
          default: {}
        },
        properties: {
          type: "object",
          additionalProperties: { $ref: "#" },
          default: {}
        },
        patternProperties: {
          type: "object",
          additionalProperties: { $ref: "#" },
          propertyNames: { format: "regex" },
          default: {}
        },
        dependencies: {
          type: "object",
          additionalProperties: {
            anyOf: [{ $ref: "#" }, { $ref: "#/definitions/stringArray" }]
          }
        },
        propertyNames: { $ref: "#" },
        const: true,
        enum: {
          type: "array",
          items: true,
          minItems: 1,
          uniqueItems: true
        },
        type: {
          anyOf: [
            { $ref: "#/definitions/simpleTypes" },
            {
              type: "array",
              items: { $ref: "#/definitions/simpleTypes" },
              minItems: 1,
              uniqueItems: true
            }
          ]
        },
        format: { type: "string" },
        contentMediaType: { type: "string" },
        contentEncoding: { type: "string" },
        if: { $ref: "#" },
        then: { $ref: "#" },
        else: { $ref: "#" },
        allOf: { $ref: "#/definitions/schemaArray" },
        anyOf: { $ref: "#/definitions/schemaArray" },
        oneOf: { $ref: "#/definitions/schemaArray" },
        not: { $ref: "#" }
      },
      default: true
    };
  }
});

// mcp/node_modules/ajv/dist/ajv.js
var require_ajv = __commonJS({
  "mcp/node_modules/ajv/dist/ajv.js"(exports, module) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.MissingRefError = exports.ValidationError = exports.CodeGen = exports.Name = exports.nil = exports.stringify = exports.str = exports._ = exports.KeywordCxt = exports.Ajv = void 0;
    var core_1 = require_core();
    var draft7_1 = require_draft7();
    var discriminator_1 = require_discriminator();
    var draft7MetaSchema = require_json_schema_draft_07();
    var META_SUPPORT_DATA = ["/properties"];
    var META_SCHEMA_ID = "http://json-schema.org/draft-07/schema";
    var Ajv2 = class extends core_1.default {
      _addVocabularies() {
        super._addVocabularies();
        draft7_1.default.forEach((v) => this.addVocabulary(v));
        if (this.opts.discriminator)
          this.addKeyword(discriminator_1.default);
      }
      _addDefaultMetaSchema() {
        super._addDefaultMetaSchema();
        if (!this.opts.meta)
          return;
        const metaSchema = this.opts.$data ? this.$dataMetaSchema(draft7MetaSchema, META_SUPPORT_DATA) : draft7MetaSchema;
        this.addMetaSchema(metaSchema, META_SCHEMA_ID, false);
        this.refs["http://json-schema.org/schema"] = META_SCHEMA_ID;
      }
      defaultMeta() {
        return this.opts.defaultMeta = super.defaultMeta() || (this.getSchema(META_SCHEMA_ID) ? META_SCHEMA_ID : void 0);
      }
    };
    exports.Ajv = Ajv2;
    module.exports = exports = Ajv2;
    module.exports.Ajv = Ajv2;
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.default = Ajv2;
    var validate_1 = require_validate();
    Object.defineProperty(exports, "KeywordCxt", { enumerable: true, get: function() {
      return validate_1.KeywordCxt;
    } });
    var codegen_1 = require_codegen();
    Object.defineProperty(exports, "_", { enumerable: true, get: function() {
      return codegen_1._;
    } });
    Object.defineProperty(exports, "str", { enumerable: true, get: function() {
      return codegen_1.str;
    } });
    Object.defineProperty(exports, "stringify", { enumerable: true, get: function() {
      return codegen_1.stringify;
    } });
    Object.defineProperty(exports, "nil", { enumerable: true, get: function() {
      return codegen_1.nil;
    } });
    Object.defineProperty(exports, "Name", { enumerable: true, get: function() {
      return codegen_1.Name;
    } });
    Object.defineProperty(exports, "CodeGen", { enumerable: true, get: function() {
      return codegen_1.CodeGen;
    } });
    var validation_error_1 = require_validation_error();
    Object.defineProperty(exports, "ValidationError", { enumerable: true, get: function() {
      return validation_error_1.default;
    } });
    var ref_error_1 = require_ref_error();
    Object.defineProperty(exports, "MissingRefError", { enumerable: true, get: function() {
      return ref_error_1.default;
    } });
  }
});

// mcp/node_modules/ajv-formats/dist/formats.js
var require_formats = __commonJS({
  "mcp/node_modules/ajv-formats/dist/formats.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.formatNames = exports.fastFormats = exports.fullFormats = void 0;
    function fmtDef(validate, compare) {
      return { validate, compare };
    }
    exports.fullFormats = {
      // date: http://tools.ietf.org/html/rfc3339#section-5.6
      date: fmtDef(date3, compareDate),
      // date-time: http://tools.ietf.org/html/rfc3339#section-5.6
      time: fmtDef(getTime(true), compareTime),
      "date-time": fmtDef(getDateTime(true), compareDateTime),
      "iso-time": fmtDef(getTime(), compareIsoTime),
      "iso-date-time": fmtDef(getDateTime(), compareIsoDateTime),
      // duration: https://tools.ietf.org/html/rfc3339#appendix-A
      duration: /^P(?!$)((\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+S)?)?|(\d+W)?)$/,
      uri,
      "uri-reference": /^(?:[a-z][a-z0-9+\-.]*:)?(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'"()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'"()*+,;=:@]|%[0-9a-f]{2})*)*)?(?:\?(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'"()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i,
      // uri-template: https://tools.ietf.org/html/rfc6570
      "uri-template": /^(?:(?:[^\x00-\x20"'<>%\\^`{|}]|%[0-9a-f]{2})|\{[+#./;?&=,!@|]?(?:[a-z0-9_]|%[0-9a-f]{2})+(?::[1-9][0-9]{0,3}|\*)?(?:,(?:[a-z0-9_]|%[0-9a-f]{2})+(?::[1-9][0-9]{0,3}|\*)?)*\})*$/i,
      // For the source: https://gist.github.com/dperini/729294
      // For test cases: https://mathiasbynens.be/demo/url-regex
      url: /^(?:https?|ftp):\/\/(?:\S+(?::\S*)?@)?(?:(?!(?:10|127)(?:\.\d{1,3}){3})(?!(?:169\.254|192\.168)(?:\.\d{1,3}){2})(?!172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})(?:[1-9]\d?|1\d\d|2[01]\d|22[0-3])(?:\.(?:1?\d{1,2}|2[0-4]\d|25[0-5])){2}(?:\.(?:[1-9]\d?|1\d\d|2[0-4]\d|25[0-4]))|(?:(?:[a-z0-9\u{00a1}-\u{ffff}]+-)*[a-z0-9\u{00a1}-\u{ffff}]+)(?:\.(?:[a-z0-9\u{00a1}-\u{ffff}]+-)*[a-z0-9\u{00a1}-\u{ffff}]+)*(?:\.(?:[a-z\u{00a1}-\u{ffff}]{2,})))(?::\d{2,5})?(?:\/[^\s]*)?$/iu,
      email: /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i,
      hostname: /^(?=.{1,253}\.?$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[-0-9a-z]{0,61}[0-9a-z])?)*\.?$/i,
      // optimized https://www.safaribooksonline.com/library/view/regular-expressions-cookbook/9780596802837/ch07s16.html
      ipv4: /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/,
      ipv6: /^((([0-9a-f]{1,4}:){7}([0-9a-f]{1,4}|:))|(([0-9a-f]{1,4}:){6}(:[0-9a-f]{1,4}|((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){5}(((:[0-9a-f]{1,4}){1,2})|:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3})|:))|(([0-9a-f]{1,4}:){4}(((:[0-9a-f]{1,4}){1,3})|((:[0-9a-f]{1,4})?:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){3}(((:[0-9a-f]{1,4}){1,4})|((:[0-9a-f]{1,4}){0,2}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){2}(((:[0-9a-f]{1,4}){1,5})|((:[0-9a-f]{1,4}){0,3}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(([0-9a-f]{1,4}:){1}(((:[0-9a-f]{1,4}){1,6})|((:[0-9a-f]{1,4}){0,4}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:))|(:(((:[0-9a-f]{1,4}){1,7})|((:[0-9a-f]{1,4}){0,5}:((25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}))|:)))$/i,
      regex,
      // uuid: http://tools.ietf.org/html/rfc4122
      uuid: /^(?:urn:uuid:)?[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i,
      // JSON-pointer: https://tools.ietf.org/html/rfc6901
      // uri fragment: https://tools.ietf.org/html/rfc3986#appendix-A
      "json-pointer": /^(?:\/(?:[^~/]|~0|~1)*)*$/,
      "json-pointer-uri-fragment": /^#(?:\/(?:[a-z0-9_\-.!$&'()*+,;:=@]|%[0-9a-f]{2}|~0|~1)*)*$/i,
      // relative JSON-pointer: http://tools.ietf.org/html/draft-luff-relative-json-pointer-00
      "relative-json-pointer": /^(?:0|[1-9][0-9]*)(?:#|(?:\/(?:[^~/]|~0|~1)*)*)$/,
      // the following formats are used by the openapi specification: https://spec.openapis.org/oas/v3.0.0#data-types
      // byte: https://github.com/miguelmota/is-base64
      byte,
      // signed 32 bit integer
      int32: { type: "number", validate: validateInt32 },
      // signed 64 bit integer
      int64: { type: "number", validate: validateInt64 },
      // C-type float
      float: { type: "number", validate: validateNumber },
      // C-type double
      double: { type: "number", validate: validateNumber },
      // hint to the UI to hide input strings
      password: true,
      // unchecked string payload
      binary: true
    };
    exports.fastFormats = {
      ...exports.fullFormats,
      date: fmtDef(/^\d\d\d\d-[0-1]\d-[0-3]\d$/, compareDate),
      time: fmtDef(/^(?:[0-2]\d:[0-5]\d:[0-5]\d|23:59:60)(?:\.\d+)?(?:z|[+-]\d\d(?::?\d\d)?)$/i, compareTime),
      "date-time": fmtDef(/^\d\d\d\d-[0-1]\d-[0-3]\dt(?:[0-2]\d:[0-5]\d:[0-5]\d|23:59:60)(?:\.\d+)?(?:z|[+-]\d\d(?::?\d\d)?)$/i, compareDateTime),
      "iso-time": fmtDef(/^(?:[0-2]\d:[0-5]\d:[0-5]\d|23:59:60)(?:\.\d+)?(?:z|[+-]\d\d(?::?\d\d)?)?$/i, compareIsoTime),
      "iso-date-time": fmtDef(/^\d\d\d\d-[0-1]\d-[0-3]\d[t\s](?:[0-2]\d:[0-5]\d:[0-5]\d|23:59:60)(?:\.\d+)?(?:z|[+-]\d\d(?::?\d\d)?)?$/i, compareIsoDateTime),
      // uri: https://github.com/mafintosh/is-my-json-valid/blob/master/formats.js
      uri: /^(?:[a-z][a-z0-9+\-.]*:)(?:\/?\/)?[^\s]*$/i,
      "uri-reference": /^(?:(?:[a-z][a-z0-9+\-.]*:)?\/?\/)?(?:[^\\\s#][^\s#]*)?(?:#[^\\\s]*)?$/i,
      // email (sources from jsen validator):
      // http://stackoverflow.com/questions/201323/using-a-regular-expression-to-validate-an-email-address#answer-8829363
      // http://www.w3.org/TR/html5/forms.html#valid-e-mail-address (search for 'wilful violation')
      email: /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i
    };
    exports.formatNames = Object.keys(exports.fullFormats);
    function isLeapYear(year) {
      return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    }
    var DATE = /^(\d\d\d\d)-(\d\d)-(\d\d)$/;
    var DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    function date3(str) {
      const matches = DATE.exec(str);
      if (!matches)
        return false;
      const year = +matches[1];
      const month = +matches[2];
      const day = +matches[3];
      return month >= 1 && month <= 12 && day >= 1 && day <= (month === 2 && isLeapYear(year) ? 29 : DAYS[month]);
    }
    function compareDate(d1, d2) {
      if (!(d1 && d2))
        return void 0;
      if (d1 > d2)
        return 1;
      if (d1 < d2)
        return -1;
      return 0;
    }
    var TIME = /^(\d\d):(\d\d):(\d\d(?:\.\d+)?)(z|([+-])(\d\d)(?::?(\d\d))?)?$/i;
    function getTime(strictTimeZone) {
      return function time3(str) {
        const matches = TIME.exec(str);
        if (!matches)
          return false;
        const hr = +matches[1];
        const min = +matches[2];
        const sec = +matches[3];
        const tz = matches[4];
        const tzSign = matches[5] === "-" ? -1 : 1;
        const tzH = +(matches[6] || 0);
        const tzM = +(matches[7] || 0);
        if (tzH > 23 || tzM > 59 || strictTimeZone && !tz)
          return false;
        if (hr <= 23 && min <= 59 && sec < 60)
          return true;
        const utcMin = min - tzM * tzSign;
        const utcHr = hr - tzH * tzSign - (utcMin < 0 ? 1 : 0);
        return (utcHr === 23 || utcHr === -1) && (utcMin === 59 || utcMin === -1) && sec < 61;
      };
    }
    function compareTime(s1, s2) {
      if (!(s1 && s2))
        return void 0;
      const t1 = (/* @__PURE__ */ new Date("2020-01-01T" + s1)).valueOf();
      const t2 = (/* @__PURE__ */ new Date("2020-01-01T" + s2)).valueOf();
      if (!(t1 && t2))
        return void 0;
      return t1 - t2;
    }
    function compareIsoTime(t1, t2) {
      if (!(t1 && t2))
        return void 0;
      const a1 = TIME.exec(t1);
      const a2 = TIME.exec(t2);
      if (!(a1 && a2))
        return void 0;
      t1 = a1[1] + a1[2] + a1[3];
      t2 = a2[1] + a2[2] + a2[3];
      if (t1 > t2)
        return 1;
      if (t1 < t2)
        return -1;
      return 0;
    }
    var DATE_TIME_SEPARATOR = /t|\s/i;
    function getDateTime(strictTimeZone) {
      const time3 = getTime(strictTimeZone);
      return function date_time(str) {
        const dateTime = str.split(DATE_TIME_SEPARATOR);
        return dateTime.length === 2 && date3(dateTime[0]) && time3(dateTime[1]);
      };
    }
    function compareDateTime(dt1, dt2) {
      if (!(dt1 && dt2))
        return void 0;
      const d1 = new Date(dt1).valueOf();
      const d2 = new Date(dt2).valueOf();
      if (!(d1 && d2))
        return void 0;
      return d1 - d2;
    }
    function compareIsoDateTime(dt1, dt2) {
      if (!(dt1 && dt2))
        return void 0;
      const [d1, t1] = dt1.split(DATE_TIME_SEPARATOR);
      const [d2, t2] = dt2.split(DATE_TIME_SEPARATOR);
      const res = compareDate(d1, d2);
      if (res === void 0)
        return void 0;
      return res || compareTime(t1, t2);
    }
    var NOT_URI_FRAGMENT = /\/|:/;
    var URI = /^(?:[a-z][a-z0-9+\-.]*:)(?:\/?\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:]|%[0-9a-f]{2})*@)?(?:\[(?:(?:(?:(?:[0-9a-f]{1,4}:){6}|::(?:[0-9a-f]{1,4}:){5}|(?:[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){4}|(?:(?:[0-9a-f]{1,4}:){0,1}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){3}|(?:(?:[0-9a-f]{1,4}:){0,2}[0-9a-f]{1,4})?::(?:[0-9a-f]{1,4}:){2}|(?:(?:[0-9a-f]{1,4}:){0,3}[0-9a-f]{1,4})?::[0-9a-f]{1,4}:|(?:(?:[0-9a-f]{1,4}:){0,4}[0-9a-f]{1,4})?::)(?:[0-9a-f]{1,4}:[0-9a-f]{1,4}|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?))|(?:(?:[0-9a-f]{1,4}:){0,5}[0-9a-f]{1,4})?::[0-9a-f]{1,4}|(?:(?:[0-9a-f]{1,4}:){0,6}[0-9a-f]{1,4})?::)|[Vv][0-9a-f]+\.[a-z0-9\-._~!$&'()*+,;=:]+)\]|(?:(?:25[0-5]|2[0-4]\d|[01]?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|[01]?\d\d?)|(?:[a-z0-9\-._~!$&'()*+,;=]|%[0-9a-f]{2})*)(?::\d*)?(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*|\/(?:(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)?|(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})+(?:\/(?:[a-z0-9\-._~!$&'()*+,;=:@]|%[0-9a-f]{2})*)*)(?:\?(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?(?:#(?:[a-z0-9\-._~!$&'()*+,;=:@/?]|%[0-9a-f]{2})*)?$/i;
    function uri(str) {
      return NOT_URI_FRAGMENT.test(str) && URI.test(str);
    }
    var BYTE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/gm;
    function byte(str) {
      BYTE.lastIndex = 0;
      return BYTE.test(str);
    }
    var MIN_INT32 = -(2 ** 31);
    var MAX_INT32 = 2 ** 31 - 1;
    function validateInt32(value) {
      return Number.isInteger(value) && value <= MAX_INT32 && value >= MIN_INT32;
    }
    function validateInt64(value) {
      return Number.isInteger(value);
    }
    function validateNumber() {
      return true;
    }
    var Z_ANCHOR = /[^\\]\\Z/;
    function regex(str) {
      if (Z_ANCHOR.test(str))
        return false;
      try {
        new RegExp(str);
        return true;
      } catch (e) {
        return false;
      }
    }
  }
});

// mcp/node_modules/ajv-formats/dist/limit.js
var require_limit = __commonJS({
  "mcp/node_modules/ajv-formats/dist/limit.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.formatLimitDefinition = void 0;
    var ajv_1 = require_ajv();
    var codegen_1 = require_codegen();
    var ops = codegen_1.operators;
    var KWDs = {
      formatMaximum: { okStr: "<=", ok: ops.LTE, fail: ops.GT },
      formatMinimum: { okStr: ">=", ok: ops.GTE, fail: ops.LT },
      formatExclusiveMaximum: { okStr: "<", ok: ops.LT, fail: ops.GTE },
      formatExclusiveMinimum: { okStr: ">", ok: ops.GT, fail: ops.LTE }
    };
    var error2 = {
      message: ({ keyword, schemaCode }) => (0, codegen_1.str)`should be ${KWDs[keyword].okStr} ${schemaCode}`,
      params: ({ keyword, schemaCode }) => (0, codegen_1._)`{comparison: ${KWDs[keyword].okStr}, limit: ${schemaCode}}`
    };
    exports.formatLimitDefinition = {
      keyword: Object.keys(KWDs),
      type: "string",
      schemaType: "string",
      $data: true,
      error: error2,
      code(cxt) {
        const { gen, data, schemaCode, keyword, it } = cxt;
        const { opts, self } = it;
        if (!opts.validateFormats)
          return;
        const fCxt = new ajv_1.KeywordCxt(it, self.RULES.all.format.definition, "format");
        if (fCxt.$data)
          validate$DataFormat();
        else
          validateFormat();
        function validate$DataFormat() {
          const fmts = gen.scopeValue("formats", {
            ref: self.formats,
            code: opts.code.formats
          });
          const fmt = gen.const("fmt", (0, codegen_1._)`${fmts}[${fCxt.schemaCode}]`);
          cxt.fail$data((0, codegen_1.or)((0, codegen_1._)`typeof ${fmt} != "object"`, (0, codegen_1._)`${fmt} instanceof RegExp`, (0, codegen_1._)`typeof ${fmt}.compare != "function"`, compareCode(fmt)));
        }
        function validateFormat() {
          const format = fCxt.schema;
          const fmtDef = self.formats[format];
          if (!fmtDef || fmtDef === true)
            return;
          if (typeof fmtDef != "object" || fmtDef instanceof RegExp || typeof fmtDef.compare != "function") {
            throw new Error(`"${keyword}": format "${format}" does not define "compare" function`);
          }
          const fmt = gen.scopeValue("formats", {
            key: format,
            ref: fmtDef,
            code: opts.code.formats ? (0, codegen_1._)`${opts.code.formats}${(0, codegen_1.getProperty)(format)}` : void 0
          });
          cxt.fail$data(compareCode(fmt));
        }
        function compareCode(fmt) {
          return (0, codegen_1._)`${fmt}.compare(${data}, ${schemaCode}) ${KWDs[keyword].fail} 0`;
        }
      },
      dependencies: ["format"]
    };
    var formatLimitPlugin = (ajv) => {
      ajv.addKeyword(exports.formatLimitDefinition);
      return ajv;
    };
    exports.default = formatLimitPlugin;
  }
});

// mcp/node_modules/ajv-formats/dist/index.js
var require_dist = __commonJS({
  "mcp/node_modules/ajv-formats/dist/index.js"(exports, module) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    var formats_1 = require_formats();
    var limit_1 = require_limit();
    var codegen_1 = require_codegen();
    var fullName = new codegen_1.Name("fullFormats");
    var fastName = new codegen_1.Name("fastFormats");
    var formatsPlugin = (ajv, opts = { keywords: true }) => {
      if (Array.isArray(opts)) {
        addFormats(ajv, opts, formats_1.fullFormats, fullName);
        return ajv;
      }
      const [formats, exportName] = opts.mode === "fast" ? [formats_1.fastFormats, fastName] : [formats_1.fullFormats, fullName];
      const list = opts.formats || formats_1.formatNames;
      addFormats(ajv, list, formats, exportName);
      if (opts.keywords)
        (0, limit_1.default)(ajv);
      return ajv;
    };
    formatsPlugin.get = (name, mode = "full") => {
      const formats = mode === "fast" ? formats_1.fastFormats : formats_1.fullFormats;
      const f = formats[name];
      if (!f)
        throw new Error(`Unknown format "${name}"`);
      return f;
    };
    function addFormats(ajv, list, fs6, exportName) {
      var _a3;
      var _b;
      (_a3 = (_b = ajv.opts.code).formats) !== null && _a3 !== void 0 ? _a3 : _b.formats = (0, codegen_1._)`require("ajv-formats/dist/formats").${exportName}`;
      for (const f of list)
        ajv.addFormat(f, fs6[f]);
    }
    module.exports = exports = formatsPlugin;
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.default = formatsPlugin;
  }
});

// engine/providers/sqlite.mjs
function loadSqlite() {
  if (sqlite) return sqlite;
  const { emitWarning } = process;
  process.emitWarning = (warning, ...rest) => {
    if (!/SQLite/.test(String(warning?.message ?? warning))) emitWarning.call(process, warning, ...rest);
  };
  try {
    sqlite = process.getBuiltinModule?.("node:sqlite") ?? null;
  } finally {
    process.emitWarning = emitWarning;
  }
  if (!sqlite) throw new Error(`noggin needs Node 22.16 or later, and this is ${process.version}`);
  return sqlite;
}
function openDatabase(file) {
  const { DatabaseSync } = loadSqlite();
  return new DatabaseSync(file);
}
async function pause(file) {
  const turn = turns.get(file);
  const times = turn && performance.now() < turn.stepBackUntil ? STEP_BACK : 1;
  const ms = times * (PAUSE_MIN_MS + Math.random() * (PAUSE_MAX_MS - PAUSE_MIN_MS));
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
  if (turn) turn.waited = performance.now() - turn.began;
}
async function takeTurn(file, deadline, signal) {
  const turn = turns.get(file) ?? { last: Promise.resolve(), began: 0, waited: 0, left: -Infinity, since: 0, stepBackUntil: 0, free: 0 };
  turns.set(file, turn);
  const before = turn.last;
  let leave;
  const left = new Promise((resolve) => {
    leave = resolve;
  });
  turn.last = before.then(() => left);
  if (!await isDoneBy(before, deadline, signal)) {
    leave();
    signal?.throwIfAborted();
    return null;
  }
  const front = performance.now();
  if (front - turn.left > PAUSE_MAX_MS) {
    turn.since = front;
  } else if (front - turn.since > TURN_MS || front < turn.stepBackUntil) {
    await pause(file);
    turn.since = performance.now();
  }
  turn.began = performance.now();
  turn.waited = 0;
  return () => {
    turn.left = performance.now();
    turn.free = turn.waited === 0 ? turn.free + 1 : 0;
    if (turn.free >= FREE_TRIES) turn.stepBackUntil = 0;
    else if (turn.waited > LONG_WAIT_MS) turn.stepBackUntil = turn.left + turn.waited;
    leave();
  };
}
function isDoneBy(promise, deadline, signal) {
  let timer;
  let stop;
  const late = new Promise((resolve) => {
    stop = () => resolve(false);
    timer = setTimeout(stop, Math.max(0, deadline - performance.now()));
    signal?.addEventListener("abort", stop);
    if (signal?.aborted) stop();
  });
  return Promise.race([promise.then(() => true), late]).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  });
}
function isBusy(error2) {
  const code = resultCode(error2);
  return code === BUSY || code === LOCKED;
}
function isCantOpen(error2) {
  return resultCode(error2) === CANT_OPEN;
}
function isDamaged(error2) {
  const code = resultCode(error2);
  return code === CORRUPT || code === NOT_A_DATABASE;
}
var BUSY, LOCKED, CORRUPT, CANT_OPEN, NOT_A_DATABASE, sqlite, PAUSE_MIN_MS, PAUSE_MAX_MS, TURN_MS, LONG_WAIT_MS, STEP_BACK, FREE_TRIES, turns, resultCode;
var init_sqlite = __esm({
  "engine/providers/sqlite.mjs"() {
    BUSY = 5;
    LOCKED = 6;
    CORRUPT = 11;
    CANT_OPEN = 14;
    NOT_A_DATABASE = 26;
    sqlite = null;
    PAUSE_MIN_MS = 5;
    PAUSE_MAX_MS = 15;
    TURN_MS = 100;
    LONG_WAIT_MS = 200;
    STEP_BACK = 8;
    FREE_TRIES = 5;
    turns = /* @__PURE__ */ new Map();
    resultCode = (error2) => typeof error2?.errcode === "number" ? error2.errcode & 255 : null;
  }
});

// engine/providers/safe-file.mjs
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
function sameBytes(a, b) {
  return a === null || b === null ? a === b : a.equals(b);
}
function fileStamp(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? stampOf2(stat) : null;
}
function fileId(file) {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.dev}:${stat.ino}` : null;
}
function realFile(file) {
  const rest = [];
  let at = path.resolve(file);
  for (let links = 0; ; ) {
    try {
      return path.join(fs.realpathSync.native(at), ...rest);
    } catch (error2) {
      if (error2.code !== "ENOENT") return path.join(at, ...rest);
    }
    const link = readLink(at);
    if (link !== null && links < 40) {
      links += 1;
      at = path.resolve(path.dirname(at), link);
      continue;
    }
    const parent = path.dirname(at);
    if (parent === at) return path.join(at, ...rest);
    rest.unshift(path.basename(at));
    at = parent;
  }
}
function readLink(file) {
  try {
    return fs.readlinkSync(file);
  } catch {
    return null;
  }
}
function createIfMissing(file, text) {
  try {
    fs.writeFileSync(file, text, { flag: "wx" });
  } catch (error2) {
    if (error2.code !== "EEXIST") throw error2;
  }
}
function createReader(file, opts = {}) {
  return readerFor(realFile(file), opts);
}
function readerFor(real, { hadContents = false, missingIsNew = false, anyContents = false, settleMs = SETTLE_MS } = {}) {
  const folder = lockFolder(real);
  const folderWasThere = fs.existsSync(folder);
  let unsettledSince = null;
  let deniedSince = null;
  let quiet = null;
  const isLastSave = (stamp) => {
    try {
      return fs.readFileSync(path.join(folder, "last-save"), "utf8") === stamp;
    } catch {
      return false;
    }
  };
  const isQuiet = (stat, stamp) => {
    const age = Date.now() - Number(stat.mtimeMs);
    if (age >= QUIET_MS) return true;
    if (quiet?.stamp !== stamp) quiet = { stamp, since: now() };
    return now() - quiet.since >= QUIET_MS;
  };
  const wasSavedBefore = () => hadContents || folderWasThere || fs.existsSync(path.join(folder, "last-save"));
  function look() {
    const stat = fs.statSync(real, { bigint: true, throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw new SafeFileError("denied", "It isn't a file.");
    if (!anyContents && (stat ? stat.size === 0n : wasSavedBefore())) {
      unsettledSince ??= now();
      if (now() - unsettledSince < settleMs) return null;
      if (stat) throw new SafeFileError("empty", "The file is empty.");
      if (hadContents && !missingIsNew) throw new SafeFileError("gone", "The file is gone.");
    }
    if (!stat) return { bytes: null, stamp: null };
    unsettledSince = null;
    const stamp = stampOf2(stat);
    if (!anyContents && !isLastSave(stamp) && !isQuiet(stat, stamp)) return null;
    const bytes = fs.readFileSync(real);
    if (fileStamp(real) !== stamp) return null;
    hadContents = true;
    return { bytes, stamp };
  }
  return {
    attempt() {
      try {
        const found = look();
        deniedSince = null;
        return found;
      } catch (error2) {
        if (error2 instanceof SafeFileError) throw error2;
        if (error2.code === "ENOENT") return null;
        deniedSince ??= now();
        if (isPassing(error2) && now() - deniedSince < DENIED_GRACE_MS) return null;
        throw denied(error2);
      }
    }
  };
}
async function readWhenSafe(reader, deadline, signal) {
  for (; ; ) {
    signal?.throwIfAborted();
    try {
      const found = reader.attempt();
      if (found) return found;
      if (now() >= deadline) throw new SafeFileError("timeout", "Another program was still changing the file.");
    } catch (error2) {
      const openElsewhere = error2.cause?.code === "EBUSY";
      if (!openElsewhere || now() >= deadline) throw error2;
    }
    await pause();
  }
}
function readFileSafely(file, opts = {}) {
  return readWhenSafe(createReader(file, opts), now() + (opts.timeoutMs ?? SAVE_TIMEOUT_MS));
}
async function takeLock(folder, deadline, signal) {
  const file = path.join(folder, "lock.db");
  let deniedSince = null;
  for (; ; ) {
    let db = null;
    let taken = false;
    try {
      fs.mkdirSync(folder, { recursive: true });
      createIfMissing(path.join(folder, ".gitignore"), "*\n");
      createIfMissing(file, "");
      const id = fileId(file);
      db = openDatabase(file);
      db.exec("PRAGMA journal_mode = MEMORY");
      while (id !== null && fileId(file) === id) {
        if (!tryLock(db)) {
          if (now() >= deadline) throw heldError(folder);
          signal?.throwIfAborted();
          await pause(folder);
          continue;
        }
        writeHolder(folder);
        taken = true;
        return {
          isOurs: () => fileId(file) === id,
          release() {
            try {
              db.exec("ROLLBACK");
            } catch {
            }
            db.close();
          }
        };
      }
    } catch (error2) {
      if (error2 instanceof SafeFileError) throw error2;
      signal?.throwIfAborted();
      const folderWentAway = error2.code === "ENOENT" || isCantOpen(error2) && !fs.existsSync(folder);
      if (!folderWentAway && !isBusy(error2)) {
        deniedSince ??= now();
        const mayPass = isPassing(error2) || process.platform === "win32" && isCantOpen(error2);
        if (!mayPass || now() - deniedSince >= DENIED_GRACE_MS) throw cantLock(file, error2);
      }
    } finally {
      if (!taken) db?.close();
    }
    if (now() >= deadline) throw new SafeFileError("timeout", "The lock folder keeps going away.");
    await pause();
  }
}
function cantLock(file, error2) {
  return new SafeFileError("denied", error2.path ? error2.message : `Couldn't lock ${file}: ${error2.message}`, error2);
}
function tryLock(db) {
  try {
    db.exec("BEGIN IMMEDIATE");
    db.exec("PRAGMA user_version = 1");
    return true;
  } catch (error2) {
    if (!isBusy(error2)) throw error2;
    if (db.isTransaction) db.exec("ROLLBACK");
    return false;
  }
}
function writeHolder(folder) {
  const holder = { pid: process.pid, name: path.parse(process.execPath).name, since: Date.now() };
  try {
    fs.writeFileSync(path.join(folder, "holder"), JSON.stringify(holder));
  } catch {
  }
}
function heldError(folder) {
  try {
    const { pid, name, since } = JSON.parse(fs.readFileSync(path.join(folder, "holder"), "utf8"));
    const time3 = new Date(since).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    return new SafeFileError("held", `Process ${pid} (${name}) has had the file locked since ${time3}.`);
  } catch {
    return new SafeFileError("held", "Another process has had the file locked for too long.");
  }
}
async function saveFile(file, change, { deadline = now() + SAVE_TIMEOUT_MS, signal, onStep, ...readerOpts } = {}) {
  const real = realFile(file);
  const folder = lockFolder(real);
  const reader = readerFor(real, readerOpts);
  let attempted = null;
  const stopSignal = () => attempted ? void 0 : signal;
  await onStep?.(1);
  for (; ; ) {
    const endTurn = await takeTurn(folder, deadline, stopSignal());
    if (!endTurn) throw heldError(folder);
    let lock = null;
    try {
      lock = await takeLock(folder, deadline, stopSignal());
      await onStep?.(2);
      const saved = await saveWithLock(lock);
      if (saved) {
        await onStep?.(8);
        return saved;
      }
    } finally {
      lock?.release();
      endTurn();
    }
    if (now() >= deadline) throw new SafeFileError("timeout", "The lock folder keeps going away.");
    await pause();
  }
  async function saveWithLock(lock) {
    let version2 = null;
    for (; ; ) {
      const current = await readWhenSafe(reader, deadline, stopSignal());
      if (attempted && sameBytes(current.bytes, attempted.bytes)) return finish(attempted);
      signal?.throwIfAborted();
      if (!version2 || !sameBytes(current.bytes, version2.madeFrom)) {
        await onStep?.(3);
        if (current.bytes) checkWritable(real);
        const { next, value } = change(current.bytes);
        await onStep?.(4);
        if (next === null) return { value, bytes: current.bytes, stamp: current.stamp };
        version2 = writeNext(Buffer.from(next), value, current.bytes);
        if (!version2) return null;
        await onStep?.(5);
        continue;
      }
      if (!lock.isOurs()) return null;
      await onStep?.(6);
      if (now() >= deadline) {
        const why = attempted ? `Another program has the file open. (${attempted.error.message})` : "It took too long.";
        throw new SafeFileError("timeout", why);
      }
      signal?.throwIfAborted();
      try {
        fs.renameSync(version2.path, real);
      } catch (error2) {
        attempted = { ...version2, error: error2 };
        if (error2.code === "ENOENT") version2 = null;
        else if (!isPassing(error2)) throw denied(error2);
        await pause();
        continue;
      }
      await onStep?.(7);
      return finish(version2);
    }
  }
  function writeNext(bytes, value, madeFrom) {
    const next = path.join(folder, `next-${crypto.randomBytes(6).toString("hex")}`);
    try {
      for (const name of fs.readdirSync(folder)) {
        if (name.startsWith("next-")) removeIfPossible(path.join(folder, name));
      }
      const mode = fs.statSync(real, { throwIfNoEntry: false })?.mode;
      const fd = fs.openSync(next, "wx", mode === void 0 ? 438 : 384);
      try {
        fs.writeFileSync(fd, bytes);
        if (mode !== void 0 && process.platform !== "win32") fs.fchmodSync(fd, mode & 4095);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      return { path: next, bytes, value, madeFrom, stamp: fileStamp(next) };
    } catch (error2) {
      if (error2.code === "ENOENT") return null;
      removeIfPossible(next);
      throw denied(error2);
    }
  }
  function finish({ bytes, value, stamp }) {
    try {
      fs.writeFileSync(path.join(folder, "last-save"), stamp);
    } catch {
    }
    return { value, bytes, stamp };
  }
}
function removeIfPossible(file) {
  try {
    fs.rmSync(file, { force: true });
  } catch {
  }
}
function checkWritable(file) {
  try {
    fs.accessSync(file, fs.constants.W_OK);
  } catch (error2) {
    if (error2.code !== "ENOENT") throw new SafeFileError("denied", "The file is read-only.", error2);
  }
}
var SAVE_TIMEOUT_MS, SETTLE_MS, QUIET_MS, DENIED_GRACE_MS, WINDOWS_PASSING_CODES, SafeFileError, now, isPassing, denied, stampOf2, lockFolder;
var init_safe_file = __esm({
  "engine/providers/safe-file.mjs"() {
    init_sqlite();
    SAVE_TIMEOUT_MS = 3e4;
    SETTLE_MS = 3e3;
    QUIET_MS = 100;
    DENIED_GRACE_MS = 1e3;
    WINDOWS_PASSING_CODES = /* @__PURE__ */ new Set(["EPERM", "EBUSY", "EACCES"]);
    SafeFileError = class extends Error {
      constructor(reason, message, cause) {
        super(message, cause ? { cause } : void 0);
        this.name = "SafeFileError";
        this.reason = reason;
      }
    };
    now = () => performance.now();
    isPassing = (error2) => process.platform === "win32" && WINDOWS_PASSING_CODES.has(error2?.code);
    denied = (error2) => new SafeFileError("denied", error2.message, error2);
    stampOf2 = (stat) => `${stat.mtimeNs}:${stat.size}:${stat.dev}:${stat.ino}`;
    lockFolder = (real) => `${real}.saving`;
  }
});

// settings/src/definitions.ts
function isSettingId(id) {
  return typeof id === "string" && Object.prototype.hasOwnProperty.call(SETTINGS, id);
}
function isSkillAppliesTo(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(([key, v]) => key === "status" ? Array.isArray(v) && v.length > 0 && v.every((s) => APPLIES_TO_STATUSES2.includes(s)) : APPLIES_TO_FLAGS2.includes(key) && typeof v === "boolean");
}
function isSkillRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value;
  if (typeof v.name !== "string" || v.name.length < 1 || v.name.length > 64 || !SKILL_NAME_RE.test(v.name)) return false;
  if (typeof v.description !== "string" || SKILL_LINE_BREAK_RE.test(v.description)) return false;
  if (v.scope !== "noggin" && v.scope !== "item" && v.scope !== "both") return false;
  if (typeof v.body !== "string" || !v.body.trim()) return false;
  if (v.appliesTo !== void 0 && (v.scope === "noggin" || !isSkillAppliesTo(v.appliesTo))) return false;
  return true;
}
function isPersonRecord(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { id, label, name } = value;
  return typeof id === "string" && /^person:[a-z]+\/\S+$/.test(id) && [label, name].every((text) => text === void 0 || typeof text === "string");
}
function matchesSettingType(type, value) {
  if (type === "number") return typeof value === "number" && Number.isFinite(value);
  if (type === "string[]") return Array.isArray(value) && value.every((v) => typeof v === "string");
  if (type === "skill[]") {
    if (!Array.isArray(value)) return false;
    const seen = /* @__PURE__ */ new Set();
    for (const v of value) {
      if (!isSkillRecord(v)) return false;
      const key = v.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
    }
    return true;
  }
  if (type === "person[]") {
    return Array.isArray(value) && value.every(isPersonRecord) && new Set(value.map((v) => v.id)).size === value.length;
  }
  return typeof value === type;
}
function sameEntry(a, b) {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameEntry(v, b[i]));
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const ao = a;
    const bo = b;
    const aKeys = Object.keys(ao);
    const bKeys = Object.keys(bo);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((k) => Object.prototype.hasOwnProperty.call(bo, k) && sameEntry(ao[k], bo[k]));
  }
  return false;
}
function sameSettingValue(a, b) {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => sameEntry(v, b[i]));
  }
  return Object.is(a, b);
}
var SETTINGS, SKILL_NAME_RE, SKILL_LINE_BREAK_RE, APPLIES_TO_STATUSES2, APPLIES_TO_FLAGS2;
var init_definitions = __esm({
  "settings/src/definitions.ts"() {
    "use strict";
    SETTINGS = {
      "item.titlePrefix": {
        id: "item.titlePrefix",
        kind: "noggin",
        type: "string",
        default: "path",
        description: "Prefix shown before each item title across views and chat summaries: 'none', 'position', 'path', or 'key'."
      },
      "tree.hiddenStates": {
        id: "tree.hiddenStates",
        kind: "noggin",
        type: "string[]",
        default: ["archived"],
        description: "Item states the tree hides: any of 'draft', 'ready', 'in_progress', 'done', 'paused', 'waiting', 'archived' (paused and archived hide their whole branch; waiting hides unstarted descendants)."
      },
      "tree.autoFold": {
        id: "tree.autoFold",
        kind: "noggin",
        type: "boolean",
        default: false,
        description: "Automatically collapse paused/archived branches, waiting branches without active work, and uniform draft or done branches."
      },
      "tree.view": {
        id: "tree.view",
        kind: "noggin",
        type: "string",
        default: "natural",
        description: "How the tree lays out items: 'orient' (orientation summary), 'natural' (the noggin's own outline), 'flow' (grouped by state), or 'timeline' (recently observed changes)."
      },
      "tree.stateColoredTitles": {
        id: "tree.stateColoredTitles",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Whether each tree row's title takes its state icon's color."
      },
      "tree.wordWrap": {
        id: "tree.wordWrap",
        kind: "global",
        type: "boolean",
        default: false,
        description: "Wrap long item titles onto multiple lines instead of clipping them."
      },
      "item.recentCommands": {
        id: "item.recentCommands",
        kind: "global",
        type: "string[]",
        default: [],
        description: "Item card: recently used actions, newest first (used to recommend actions)."
      },
      "menus.pinned": {
        id: "menus.pinned",
        kind: "global",
        type: "string[]",
        default: [],
        description: "Submenus kept open inside their menu."
      },
      "quickAdd.action": {
        id: "quickAdd.action",
        kind: "global",
        type: "string",
        default: "add",
        description: "What the quick add button does, remembered from its menu: 'add', 'child', 'peer', 'new-session', or 'skill:<name>'."
      },
      "quickAdd.collapsed": {
        id: "quickAdd.collapsed",
        kind: "global",
        type: "boolean",
        default: false,
        description: `Show quick add as a "+" while it isn't in use.`
      },
      "skills.runIn": {
        id: "skills.runIn",
        kind: "global",
        type: "string",
        default: "nested",
        description: "Where skills run when you click them: 'nested' (a new chat nested under this one) or 'chat' (the current chat)."
      },
      "ui.ignoreReducedMotion": {
        id: "ui.ignoreReducedMotion",
        kind: "global",
        type: "boolean",
        default: false,
        description: "Keep noggin animations running even when the OS or RDP reports prefers-reduced-motion."
      },
      "ui.animations": {
        id: "ui.animations",
        kind: "global",
        type: "string",
        default: "neuron",
        description: "How noggin shows what just changed: 'off', 'simple', 'neuron', 'cell', or 'droplet'. The last three use 'simple' where WebGL 2 isn't available."
      },
      "theme": {
        id: "theme",
        kind: "global",
        type: "string",
        default: "system",
        description: "Color theme for hosts that offer a Theme menu: 'system' (follow the OS), 'light', or 'dark'."
      },
      "panes.autoCollapseOnOpen": {
        id: "panes.autoCollapseOnOpen",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Collapse other expanded noggin panes when opening a noggin."
      },
      "noggin.openInNewChats": {
        id: "noggin.openInNewChats",
        kind: "global",
        type: "boolean",
        default: true,
        description: "The first time a new chat adds or changes an item, open the noggin next to it, showing only that chat's items."
      },
      "recents": {
        id: "recents",
        kind: "global",
        type: "string[]",
        default: [],
        description: "Recently opened noggin URIs, most recent first, shared across hosts on this machine."
      },
      "agentTodos.enabled": {
        id: "agentTodos.enabled",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Whether the Agent todos panel is shown."
      },
      "agentTodos.open": {
        id: "agentTodos.open",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Whether the Agent todos panel is expanded."
      },
      "agentTodos.hiddenStatuses": {
        id: "agentTodos.hiddenStatuses",
        kind: "global",
        type: "string[]",
        default: [],
        description: "Statuses the Agent todos panel filters out: any of 'ready', 'in_progress', 'done', 'paused', 'waiting', 'unknown'."
      },
      "demos.enabled": {
        id: "demos.enabled",
        kind: "global",
        type: "boolean",
        default: false,
        description: "Show a bar at the bottom for playing short demos of how noggin works."
      },
      "agent.instructions": {
        id: "agent.instructions",
        kind: "global",
        type: "string",
        default: "",
        description: "Your instructions (markdown) for how agents keep all your noggins up to date. Each noggin can add its own on top."
      },
      "agent.skills": {
        id: "agent.skills",
        kind: "global",
        type: "skill[]",
        default: [],
        description: "Your custom noggin skills available across all your noggins on this machine."
      },
      "agent.sessionStartContext": {
        id: "agent.sessionStartContext",
        kind: "global",
        type: "boolean",
        default: true,
        description: "At the start of a chat, give the agent the noggin protocol, your and the noggin's instructions, and which noggin file is in use."
      },
      "agent.promptContext": {
        id: "agent.promptContext",
        kind: "global",
        type: "boolean",
        default: true,
        description: "With each prompt, list the open items this chat changed last. From the second message on, if the chat hasn't worked on any item, remind the agent to start or add one. Also give the agent the full context again when it hasn't had it yet, after a compaction, or when the instructions change."
      },
      "agent.midTurnNudge": {
        id: "agent.midTurnNudge",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Mid-turn, remind the agent to update the noggin when its todo list changes or once per turn after file edits while the noggin has not changed."
      },
      "agent.progressReminder": {
        id: "agent.progressReminder",
        kind: "global",
        type: "boolean",
        default: true,
        description: "While the noggin shows an agent as working, remind the agent to post a one-line status when it hasn't said what it's doing soon after starting, or hasn't posted for about two minutes."
      },
      "agent.stopCheck": {
        id: "agent.stopCheck",
        kind: "global",
        type: "boolean",
        default: false,
        description: "When a turn that edited files ends without changing the noggin, send the agent back once to reconcile it. Costs an extra model turn. In apps that collapse finished replies, the follow-up turn can fold the agent's real answer behind the collapsed steps."
      },
      "agent.nextPromptReminder": {
        id: "agent.nextPromptReminder",
        kind: "global",
        type: "boolean",
        default: false,
        description: "When the previous turn did work without changing the noggin, remind the agent to reconcile it before the new request."
      },
      "agent.changeSummary": {
        id: "agent.changeSummary",
        kind: "global",
        type: "boolean",
        default: true,
        description: "Keep the protocol rule that a reply which changed the noggin ends with a one-line summary of the changes."
      },
      "agent.subagentContext": {
        id: "agent.subagentContext",
        kind: "global",
        type: "boolean",
        default: false,
        description: "Give helper agents the same noggin context as the main agent."
      },
      "agent.replaceAskUser": {
        id: "agent.replaceAskUser",
        kind: "global",
        type: "boolean",
        default: true,
        description: "When an agent asks you a question, show it as a card in the noggin instead of a form in the chat. The agent waits for your answer either way. You still get the form when there's no noggin to show it in. Turning this on applies to new chats."
      },
      "identity.current": {
        id: "identity.current",
        kind: "noggin",
        type: "string",
        default: "",
        description: "Which of your IDs you work under in this noggin. Chosen for you the first time it's needed."
      },
      "identity.mine": {
        id: "identity.mine",
        kind: "global",
        type: "person[]",
        default: [],
        description: "IDs known to be yours: found on this computer, or typed in. Changes made under any of them are shown as yours."
      },
      "identity.unnamedIsOther": {
        id: "identity.unnamedIsOther",
        kind: "noggin",
        type: "boolean",
        default: false,
        description: "The changes saved in this noggin as 'user', before noggin could tell people apart, are someone else's."
      }
    };
    SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
    SKILL_LINE_BREAK_RE = /[\r\n]/;
    APPLIES_TO_STATUSES2 = ["draft", "pending", "in_progress", "done"];
    APPLIES_TO_FLAGS2 = ["waiting", "paused", "archived"];
  }
});

// settings/src/errors.ts
var NogginSettingsError;
var init_errors = __esm({
  "settings/src/errors.ts"() {
    "use strict";
    NogginSettingsError = class extends Error {
      code;
      constructor(code, message, options) {
        super(message, options);
        this.name = "NogginSettingsError";
        this.code = code;
      }
    };
  }
});

// settings/src/document.ts
function emptySettingsDocument() {
  return { format: SETTINGS_FORMAT, version: SETTINGS_FORMAT_VERSION, global: {}, noggins: {} };
}
function isPlainObject3(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function parseSettingsDocument(text, source) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    throw new NogginSettingsError("corrupt-settings", `${source} isn't valid JSON: ${err.message}`);
  }
  if (!isPlainObject3(raw) || raw.format !== SETTINGS_FORMAT) {
    throw new NogginSettingsError("corrupt-settings", `${source} isn't a noggin settings file (no "format": "${SETTINGS_FORMAT}")`);
  }
  if (raw.version !== SETTINGS_FORMAT_VERSION) {
    throw new NogginSettingsError("corrupt-settings", `${source} has settings version ${JSON.stringify(raw.version)}; this noggin understands version ${SETTINGS_FORMAT_VERSION}`);
  }
  const global = raw.global ?? {};
  const noggins = raw.noggins ?? {};
  if (!isPlainObject3(global) || !isPlainObject3(noggins) || !Object.values(noggins).every(isPlainObject3)) {
    throw new NogginSettingsError("corrupt-settings", `${source} has a malformed "global" or "noggins" section`);
  }
  return {
    ...raw,
    format: SETTINGS_FORMAT,
    version: SETTINGS_FORMAT_VERSION,
    global,
    noggins
  };
}
function serializeSettingsDocument(doc) {
  return JSON.stringify(doc, null, 2) + "\n";
}
function readSetting(doc, def, key) {
  const scope = key === null ? doc.global : doc.noggins[key];
  const stored = scope?.[def.id];
  return matchesSettingType(def.type, stored) ? stored : def.default;
}
function withSetting(doc, id, value, key) {
  if (key === null) return { ...doc, global: { ...doc.global, [id]: value } };
  return { ...doc, noggins: { ...doc.noggins, [key]: { ...doc.noggins[key], [id]: value } } };
}
function diffSettingsDocuments(before, after) {
  const changes = [];
  const nogginKeys = /* @__PURE__ */ new Set([...Object.keys(before.noggins), ...Object.keys(after.noggins)]);
  for (const def of Object.values(SETTINGS)) {
    const id = def.id;
    if (def.kind === "global") {
      const value = readSetting(after, def, null);
      if (!sameSettingValue(value, readSetting(before, def, null))) changes.push({ id, value });
      continue;
    }
    for (const noggin of nogginKeys) {
      const value = readSetting(after, def, noggin);
      if (!sameSettingValue(value, readSetting(before, def, noggin))) changes.push({ id, value, noggin });
    }
  }
  return changes;
}
var SETTINGS_FORMAT, SETTINGS_FORMAT_VERSION;
var init_document = __esm({
  "settings/src/document.ts"() {
    "use strict";
    init_definitions();
    init_errors();
    SETTINGS_FORMAT = "noggin-settings";
    SETTINGS_FORMAT_VERSION = 1;
  }
});

// settings/src/normalize.ts
function nogginSettingsKey(location) {
  if (typeof location !== "string" || !location.trim()) {
    throw new NogginSettingsError("invalid-noggin", "a noggin location is required");
  }
  if (WINDOWS_DRIVE_PATH.test(location) || UNC_PATH.test(location)) {
    return fileUrl(location.replace(/\\/g, "/"));
  }
  if (location.startsWith("/")) return fileUrl(location);
  if (/^file:/i.test(location)) {
    let url3;
    try {
      url3 = new URL(location);
    } catch {
      throw new NogginSettingsError("invalid-noggin", `not a valid file URL: ${location}`);
    }
    return lowercaseDrive(url3.href);
  }
  if (SCHEME.test(location)) return location;
  throw new NogginSettingsError("invalid-noggin", `noggin location must be absolute: ${location}`);
}
function isNogginUri(value) {
  return typeof value === "string" && /^[a-z][a-z0-9+.-]*:\/\/\S/i.test(value);
}
function fileUrl(slashedPath) {
  const prefix = slashedPath.startsWith("//") ? "file:" : slashedPath.startsWith("/") ? "file://" : "file:///";
  return lowercaseDrive(new URL(prefix + slashedPath).href);
}
function lowercaseDrive(href) {
  return href.replace(/^file:\/\/\/([A-Za-z]):/, (_m, drive) => `file:///${drive.toLowerCase()}:`);
}
var WINDOWS_DRIVE_PATH, UNC_PATH, SCHEME;
var init_normalize = __esm({
  "settings/src/normalize.ts"() {
    "use strict";
    init_errors();
    WINDOWS_DRIVE_PATH = /^[A-Za-z]:[\\/]/;
    UNC_PATH = /^[\\/]{2}[^\\/]/;
    SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
  }
});

// settings/src/store.ts
function checkSettingAccess(id, noggin, normalize = nogginSettingsKey) {
  if (!isSettingId(id)) throw new NogginSettingsError("unknown-setting", `unknown setting '${id}'`);
  const def = SETTINGS[id];
  const hasNoggin = noggin !== void 0 && noggin !== null;
  if (def.kind === "global" && hasNoggin) {
    throw new NogginSettingsError("noggin-not-allowed", `'${id}' is a global setting; it can't be set per noggin`);
  }
  if (def.kind === "noggin" && !hasNoggin) {
    throw new NogginSettingsError("noggin-required", `'${id}' is a per-noggin setting; name the noggin`);
  }
  return { def, key: hasNoggin ? normalize(noggin) : null };
}
function checkSettingValue(def, value) {
  if (!matchesSettingType(def.type, value)) {
    throw new NogginSettingsError("invalid-value", `'${def.id}' must be a ${def.type}; got ${JSON.stringify(value)}`);
  }
}
function createDocumentSettingsStore(backend) {
  const listeners = /* @__PURE__ */ new Set();
  const report = (error2) => {
    const err = error2 instanceof NogginSettingsError ? error2 : new NogginSettingsError("settings-io", String(error2?.message ?? error2), { cause: error2 });
    backend.onError?.(err);
  };
  let doc = emptySettingsDocument();
  try {
    doc = backend.load() ?? doc;
  } catch (err) {
    report(err);
  }
  function replace(next) {
    const changes = diffSettingsDocuments(doc, next);
    doc = next;
    for (const change of changes) {
      for (const listener of [...listeners]) {
        try {
          listener(change);
        } catch {
        }
      }
    }
  }
  return {
    get(id, noggin) {
      const { def, key } = checkSettingAccess(id, noggin, backend.normalize);
      return readSetting(doc, def, key);
    },
    async set(id, value, noggin, opts) {
      const { def, key } = checkSettingAccess(id, noggin, backend.normalize);
      checkSettingValue(def, value);
      const saved = backend.update((stored) => withSetting(stored, id, value, key), opts);
      replace(saved instanceof Promise ? await saved : saved);
    },
    onDidChange(listener) {
      listeners.add(listener);
      return { dispose: () => {
        listeners.delete(listener);
      } };
    },
    refresh() {
      try {
        const next = backend.load();
        if (next !== void 0) replace(next ?? emptySettingsDocument());
      } catch (err) {
        report(err);
      }
    }
  };
}
var init_store = __esm({
  "settings/src/store.ts"() {
    "use strict";
    init_definitions();
    init_document();
    init_errors();
    init_normalize();
  }
});

// settings/src/file-store.ts
var file_store_exports = {};
__export(file_store_exports, {
  defaultSettingsPath: () => defaultSettingsPath,
  openFileSettingsStore: () => openFileSettingsStore
});
import fs3 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";
function defaultSettingsPath(env = process.env) {
  const home = env.NOGGIN_HOME?.trim() || path3.join(os2.homedir(), ".noggin");
  return path3.resolve(home, "settings.json");
}
function openFileSettingsStore(opts = {}) {
  const file = path3.resolve(opts.path ?? defaultSettingsPath());
  let tail = Promise.resolve();
  let stamp = null;
  let hadContents = false;
  let reader = null;
  let firstLoad = true;
  const load2 = () => {
    const isFirst = firstLoad;
    firstLoad = false;
    reader ??= createReader(file, { hadContents, missingIsNew: true });
    const seen = stampOrProblem2(file);
    try {
      const found = reader.attempt();
      if (!found) return isFirst ? readAsItIs(file) : void 0;
      reader = null;
      stamp = found.stamp;
      hadContents = found.bytes !== null;
      return parse3(found.bytes, file);
    } catch (error2) {
      reader = null;
      stamp = seen;
      throw settingsProblem(error2, file);
    }
  };
  const store = createDocumentSettingsStore({
    load: load2,
    update(change, { signal } = {}) {
      const deadline = performance.now() + SAVE_TIMEOUT_MS;
      const saving = tail.then(async () => {
        try {
          const saved = await saveFile(file, (bytes) => {
            const value = change(parse3(bytes, file) ?? emptySettingsDocument());
            return { next: serializeSettingsDocument(value), value };
          }, { deadline, hadContents, missingIsNew: true, signal });
          reader = null;
          stamp = saved.stamp;
          hadContents = true;
          return saved.value;
        } catch (error2) {
          if (signal?.aborted && error2 === signal.reason) throw error2;
          throw settingsProblem(error2, file, "NOT saved. ");
        }
      });
      tail = saving.catch(() => {
      });
      return saving;
    },
    normalize: (location) => nogginSettingsKey(isUrlOrAbsolute(location) ? location : path3.resolve(location)),
    onError: opts.onError
  });
  const timer = opts.watch === false ? null : setInterval(() => {
    if (reader || stampOrProblem2(file) !== stamp) store.refresh();
  }, opts.pollIntervalMs ?? 500);
  timer?.unref();
  return {
    path: file,
    get: store.get,
    set: store.set,
    onDidChange: store.onDidChange,
    dispose() {
      if (timer) clearInterval(timer);
    }
  };
}
function isUrlOrAbsolute(location) {
  return path3.isAbsolute(location) || /^[A-Za-z][A-Za-z0-9+.-]+:/.test(location);
}
function parse3(bytes, file) {
  return bytes && parseSettingsDocument(new TextDecoder().decode(bytes), file);
}
function readAsItIs(file) {
  try {
    return parse3(fs3.readFileSync(file), file) ?? void 0;
  } catch {
    return void 0;
  }
}
function stampOrProblem2(file) {
  try {
    return fileStamp(file);
  } catch (error2) {
    return String(error2.code);
  }
}
function settingsProblem(error2, file, prefix = "") {
  if (error2 instanceof NogginSettingsError) {
    return prefix ? new NogginSettingsError(error2.code, prefix + error2.message, { cause: error2 }) : error2;
  }
  const { message, reason } = error2;
  const advice = reason === "empty" ? " Delete it to go back to the default settings." : "";
  return new NogginSettingsError("settings-io", `${prefix}${message}${advice} (${file})`, { cause: error2 });
}
var init_file_store = __esm({
  "settings/src/file-store.ts"() {
    "use strict";
    init_safe_file();
    init_document();
    init_errors();
    init_normalize();
    init_store();
  }
});

// settings/src/collaborators.ts
function applyCollaboratorChanges(rows, id, changes) {
  const before = rows.find((row) => row.id === id);
  if (!before && !changes.seenAt) return rows;
  const after = before ? { ...before } : { id, seenAt: changes.seenAt };
  if (changes.seenAt && isNewer(changes.seenAt, before?.seenAt)) after.seenAt = changes.seenAt;
  if (changes.reading && isNewer(changes.reading.at, before?.reading?.at)) after.reading = changes.reading;
  if ((changes.workspace || changes.attachments) && before?.host !== changes.host) {
    after.host = changes.host;
    after.workspace = after.worktree = after.branch = after.attachments = void 0;
  }
  if (changes.workspace) {
    const isSameFolder = after.workspace === changes.workspace;
    after.workspace = changes.workspace;
    after.worktree = (changes.worktree ?? (isSameFolder && after.worktree)) || void 0;
    after.branch = changes.branch || (isSameFolder ? after.branch : void 0);
  }
  if (changes.attachments && !isSameList(changes.attachments, after.attachments ?? [])) {
    after.attachments = changes.attachments.length > 0 ? changes.attachments : void 0;
  }
  const isSame = before && Object.keys(after).every((field) => after[field] === before[field]);
  if (isSame) return rows;
  return before ? rows.map((row) => row === before ? after : row) : [...rows, after];
}
var isNewer, isSameList;
var init_collaborators = __esm({
  "settings/src/collaborators.ts"() {
    "use strict";
    isNewer = (at, than) => than === void 0 || Date.parse(at) > Date.parse(than);
    isSameList = (a, b) => a.length === b.length && a.every((entry, i) => ["kind", "target", "label", "role"].every((field) => entry[field] === b[i][field]));
  }
});

// settings/src/notifications.ts
var notifications_exports = {};
__export(notifications_exports, {
  BUILT_IN_NOTIFICATION_ACTIONS: () => BUILT_IN_NOTIFICATION_ACTIONS,
  MAX_NOTIFICATION_CHOICES: () => MAX_NOTIFICATION_CHOICES,
  MAX_STORED_NOTIFICATIONS: () => MAX_STORED_NOTIFICATIONS,
  NOTIFICATIONS_FORMAT: () => NOTIFICATIONS_FORMAT,
  NOTIFICATIONS_VERSION: () => NOTIFICATIONS_VERSION,
  applyDismissNotifications: () => applyDismissNotifications,
  applyPatchNotificationIdentity: () => applyPatchNotificationIdentity,
  applyPostNotification: () => applyPostNotification,
  cleanNotificationAnswer: () => cleanNotificationAnswer,
  createMemoryNotificationStore: () => createMemoryNotificationStore,
  emptyNotificationsDocument: () => emptyNotificationsDocument,
  filterNotifications: () => filterNotifications,
  findStaleItemNotificationIds: () => findStaleItemNotificationIds,
  isSameNotificationScope: () => isSameNotificationScope,
  normalizeNotificationUri: () => normalizeNotificationUri,
  reconcileStaleItemNotifications: () => reconcileStaleItemNotifications,
  replaceNotifications: () => replaceNotifications,
  sanitizeNotification: () => sanitizeNotification,
  sanitizeNotificationsDocument: () => sanitizeNotificationsDocument
});
function normalizeNotificationUri(uri) {
  const trimmed = String(uri ?? "").trim();
  if (!trimmed) return "";
  return nogginSettingsKey(trimmed);
}
function cleanSingleLine(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}
function cleanMultiline(value) {
  if (typeof value !== "string") return void 0;
  const trimmed = value.trim();
  return trimmed || void 0;
}
function choiceAction(rec) {
  const action = typeof rec.action === "string" ? rec.action.trim() : "reply";
  return VALID_ACTIONS.has(action) ? action : "reply";
}
function checkPostedChoices(raw) {
  if (!Array.isArray(raw)) return;
  if (raw.length > MAX_NOTIFICATION_CHOICES) {
    throw new Error(`a notification can have at most ${MAX_NOTIFICATION_CHOICES} choices, but this one has ${raw.length}. Nothing was posted: post it again with ${MAX_NOTIFICATION_CHOICES} or fewer`);
  }
  raw.forEach((entry, i) => {
    const rec = entry && typeof entry === "object" ? entry : {};
    if (choiceAction(rec) === "reply" && !cleanSingleLine(rec.label)) {
      throw new Error(`choice ${i + 1} is a reply, so it needs a \`label\`. Nothing was posted`);
    }
  });
}
function normalizeChoices(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return void 0;
  const out = [];
  let sawPrimary = false;
  for (let i = 0; i < raw.length && out.length < MAX_NOTIFICATION_CHOICES; i++) {
    const entry = raw[i];
    if (!entry || typeof entry !== "object") continue;
    const rec = entry;
    const action = choiceAction(rec);
    const label = action === "reply" ? cleanSingleLine(rec.label) : BUILT_IN_NOTIFICATION_ACTIONS[action].label;
    if (!label) continue;
    const description = cleanMultiline(rec.description);
    const id = cleanSingleLine(rec.id) || `c-${out.length + 1}`;
    const reply = action === "reply" ? cleanMultiline(rec.reply) : void 0;
    const primary = rec.primary === true && !sawPrimary;
    if (primary) sawPrimary = true;
    out.push({
      id,
      label,
      ...description ? { description } : {},
      action,
      ...reply ? { reply } : {},
      ...primary ? { primary: true } : {}
    });
  }
  return out.length > 0 ? out : void 0;
}
function cleanValue(raw) {
  if (typeof raw === "string" || typeof raw === "boolean") return raw;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : void 0;
  return Array.isArray(raw) ? raw.filter((v) => typeof v === "string") : void 0;
}
function cleanOptions(raw) {
  const out = /* @__PURE__ */ new Map();
  for (const entry of Array.isArray(raw) ? raw : []) {
    const { value, label: rawLabel, description: rawDescription } = asRecord(entry);
    if (typeof value !== "string" || out.has(value)) continue;
    const label = cleanSingleLine(rawLabel);
    const description = cleanMultiline(rawDescription);
    out.set(value, { value, ...label ? { label } : {}, ...description ? { description } : {} });
  }
  return [...out.values()];
}
function checkPostedFields(raw) {
  if (raw === void 0) return;
  if (!Array.isArray(raw)) throw new Error("`fields` must be a list. Nothing was posted");
  const names = /* @__PURE__ */ new Set();
  raw.forEach((entry, i) => {
    const { name, type, options } = asRecord(entry);
    const fail = (why) => {
      throw new Error(`field ${i + 1} ${why}. Nothing was posted`);
    };
    if (typeof name !== "string" || !name) fail("needs a `name`");
    if (names.has(name)) fail(`has the same \`name\` as another ("${name}")`);
    names.add(name);
    if (!FIELD_TYPES.has(type)) fail(`needs a \`type\`: ${[...FIELD_TYPES].join(", ")}`);
    if (hasOptions(type) && cleanOptions(options).length === 0) fail(`is a ${type}, so it needs \`options\`, each with a \`value\``);
  });
}
function cleanFields(raw) {
  if (!Array.isArray(raw)) return void 0;
  const out = /* @__PURE__ */ new Map();
  for (const entry of raw) {
    const rec = asRecord(entry);
    const { name, type } = rec;
    if (typeof name !== "string" || !name || out.has(name) || !FIELD_TYPES.has(type)) continue;
    const options = hasOptions(type) ? cleanOptions(rec.options) : void 0;
    if (options?.length === 0) continue;
    const label = cleanSingleLine(rec.label);
    const description = cleanMultiline(rec.description);
    const value = cleanValue(rec.default);
    out.set(name, {
      name,
      type,
      ...label ? { label } : {},
      ...description ? { description } : {},
      ...options ? { options } : {},
      ...value !== void 0 ? { default: value } : {}
    });
  }
  return out.size > 0 ? [...out.values()] : void 0;
}
function cleanNotificationAnswer(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const rec = raw;
  const values = rec.values && typeof rec.values === "object" ? Object.fromEntries(Object.entries(rec.values).flatMap(([name, v]) => {
    const value = cleanValue(v);
    return value === void 0 ? [] : [[name, value]];
  })) : void 0;
  const text = cleanMultiline(rec.text);
  const action = typeof rec.action === "string" && rec.action !== "reply" && VALID_ACTIONS.has(rec.action) ? rec.action : void 0;
  if (!values && !text && !action) return void 0;
  return { ...values ? { values } : {}, ...text ? { text } : {}, ...action ? { action } : {} };
}
function cleanRun(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const rec = raw;
  return {
    ...rec.phase === "starting" || rec.phase === "blocked" ? { phase: rec.phase } : {},
    origin: rec.origin === "agent" ? "agent" : "item",
    ...typeof rec.request === "string" && rec.request ? { request: rec.request } : {},
    ...isAnswer(rec.answers) ? { answers: { id: rec.answers.id, updatedAt: rec.answers.updatedAt } } : {},
    ...rec.delivered === true ? { delivered: true } : {},
    ...typeof rec.conversationId === "string" && rec.conversationId ? { conversationId: rec.conversationId } : {},
    ...rec.posted === true ? { posted: true } : {},
    ...rec.hidden === true ? { hidden: true } : {},
    ...typeof rec.statusAt === "string" && rec.statusAt ? { statusAt: rec.statusAt } : {},
    ...typeof rec.pickedUpAt === "string" && rec.pickedUpAt ? { pickedUpAt: rec.pickedUpAt } : {}
  };
}
function cleanEnded(raw) {
  if (!raw || typeof raw !== "object") return void 0;
  const rec = raw;
  const [id, startedAt, endedAt, summary, status] = [rec.id, rec.startedAt, rec.endedAt, rec.summary, rec.status].map(cleanSingleLine);
  const run = cleanRun(rec.run);
  const body = cleanMultiline(rec.body);
  if (!id || !startedAt || !endedAt || !summary || !run) return void 0;
  return { id, startedAt, ...status ? { status } : {}, run, endedAt, summary, ...body ? { body } : {} };
}
function isSameNotificationScope(a, b) {
  return a.collaboratorId === b.collaboratorId && (a.itemKey ?? "") === (b.itemKey ?? "") && normalizeNotificationUri(a.nogginUri) === normalizeNotificationUri(b.nogginUri);
}
function replaceNotifications(doc, notifications, seq) {
  return { ...doc, seq, notifications: notifications.slice(-MAX_STORED_NOTIFICATIONS) };
}
function sanitizeNotification(raw) {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw;
  const id = cleanSingleLine(rec.id);
  const nogginUri = cleanSingleLine(rec.nogginUri);
  const collaboratorId = cleanSingleLine(rec.collaboratorId);
  const summary = cleanSingleLine(rec.summary);
  if (!id || !nogginUri || !collaboratorId || !summary && rec.kind !== "running") return null;
  const seq = typeof rec.seq === "number" && Number.isInteger(rec.seq) && rec.seq >= 0 ? rec.seq : 0;
  const kind = rec.kind === "running" ? "running" : void 0;
  const now3 = (/* @__PURE__ */ new Date()).toISOString();
  const createdAt = cleanSingleLine(rec.createdAt) || now3;
  const updatedAt = cleanSingleLine(rec.updatedAt) || createdAt;
  const itemKey = cleanSingleLine(rec.itemKey) || void 0;
  const collaboratorName = cleanSingleLine(rec.collaboratorName) || void 0;
  const sessionLink = cleanSingleLine(rec.sessionLink) || void 0;
  const isNestedSession = typeof rec.isNestedSession === "boolean" ? rec.isNestedSession : void 0;
  const skillName = cleanSingleLine(rec.skillName) || void 0;
  const body = cleanMultiline(rec.body);
  const choices = normalizeChoices(rec.choices);
  const allowReply = kind === "running" ? false : rec.allowReply === false ? false : true;
  const run = kind === "running" ? cleanRun(rec.run) : void 0;
  const ended = kind === "running" ? void 0 : cleanEnded(rec.ended);
  const fields = kind === "running" ? void 0 : cleanFields(rec.fields);
  const wait = kind === "running" ? void 0 : cleanSingleLine(rec.wait) || void 0;
  const answer = wait ? cleanNotificationAnswer(rec.answer) : void 0;
  return {
    id,
    seq,
    ...kind ? { kind } : {},
    nogginUri,
    ...itemKey ? { itemKey } : {},
    collaboratorId,
    ...collaboratorName ? { collaboratorName } : {},
    ...sessionLink ? { sessionLink } : {},
    ...isNestedSession !== void 0 ? { isNestedSession } : {},
    ...skillName ? { skillName } : {},
    ...skillName && rec.startedForSkill === true ? { startedForSkill: true } : {},
    summary,
    ...run ? { run } : {},
    ...ended ? { ended } : {},
    ...ended && rec.automatic === true ? { automatic: true } : {},
    ...body ? { body } : {},
    ...choices ? { choices } : {},
    ...fields ? { fields } : {},
    ...wait ? { wait } : {},
    ...answer ? { answer } : {},
    allowReply,
    createdAt,
    updatedAt
  };
}
function emptyNotificationsDocument() {
  return {
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: 0,
    notifications: []
  };
}
function sanitizeNotificationsDocument(raw) {
  if (!raw || typeof raw !== "object") return emptyNotificationsDocument();
  const rec = raw;
  if (rec.format !== NOTIFICATIONS_FORMAT || rec.version !== NOTIFICATIONS_VERSION) {
    return emptyNotificationsDocument();
  }
  const seen = /* @__PURE__ */ new Set();
  const notifications = [];
  let maxSeq = typeof rec.seq === "number" && Number.isInteger(rec.seq) && rec.seq >= 0 ? rec.seq : 0;
  if (Array.isArray(rec.notifications)) {
    for (const entry of rec.notifications) {
      const clean = sanitizeNotification(entry);
      if (!clean || seen.has(clean.id)) continue;
      seen.add(clean.id);
      if (clean.seq > maxSeq) maxSeq = clean.seq;
      notifications.push(clean);
    }
  }
  notifications.sort((a, b) => a.seq - b.seq || a.id.localeCompare(b.id));
  const trimmed = notifications.length > MAX_STORED_NOTIFICATIONS ? notifications.slice(notifications.length - MAX_STORED_NOTIFICATIONS) : notifications;
  return {
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: maxSeq,
    notifications: trimmed
  };
}
function generateNotificationId() {
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 10);
  return `ntf-${stamp}-${rand}`;
}
function applyPostNotification(doc, input) {
  const nogginUri = cleanSingleLine(input?.nogginUri);
  const collaboratorId = cleanSingleLine(input?.collaboratorId);
  const summary = cleanSingleLine(input?.summary);
  if (!nogginUri) throw new Error("notification nogginUri is required");
  if (!isNogginUri(nogginUri)) throw new Error(`notification nogginUri has to be a URI, not '${nogginUri}'`);
  if (!collaboratorId) throw new Error("notification collaboratorId is required");
  if (!summary && input?.kind !== "running") throw new Error("notification summary is required");
  checkPostedChoices(input.choices);
  checkPostedFields(input.fields);
  const kind = input.kind === "running" ? "running" : void 0;
  const itemKey = cleanSingleLine(input.itemKey) || void 0;
  const collaboratorName = cleanSingleLine(input.collaboratorName) || void 0;
  const sessionLink = cleanSingleLine(input.sessionLink) || void 0;
  const isNestedSession = typeof input.isNestedSession === "boolean" ? input.isNestedSession : void 0;
  const run = kind === "running" ? cleanRun(input.run) : void 0;
  const body = cleanMultiline(input.body);
  const choices = kind === "running" ? void 0 : normalizeChoices(input.choices);
  const allowReply = kind === "running" ? false : input.allowReply === false ? false : true;
  const fields = kind === "running" ? void 0 : cleanFields(input.fields);
  const wait = kind === "running" ? void 0 : cleanSingleLine(input.wait) || void 0;
  const replace = input.replace !== false && !wait;
  const now3 = (/* @__PURE__ */ new Date()).toISOString();
  const nextSeq = doc.seq + 1;
  const scope = { nogginUri, itemKey, collaboratorId };
  const existing = kind === void 0 && replace ? doc.notifications.find((n) => n.kind !== "running" && !n.wait && isSameNotificationScope(n, scope)) : void 0;
  const working = (n) => n.kind === "running" && n.run?.phase !== "starting" && n.collaboratorId === collaboratorId;
  const existingId = existing?.id;
  const existingCreatedAt = existing?.createdAt;
  const source = kind === void 0 ? [doc.notifications.find((n) => working(n) && isSameNotificationScope(n, scope)), existing].find((n) => n?.skillName) : void 0;
  const skillName = cleanSingleLine(input.skillName) || source?.skillName;
  const startedForSkill = Boolean(skillName) && (input.startedForSkill === true || source?.startedForSkill === true && source.skillName === skillName);
  const kept = doc.notifications.filter((n) => n !== existing);
  const notification = {
    id: existingId ?? generateNotificationId(),
    seq: nextSeq,
    ...kind ? { kind } : {},
    nogginUri,
    ...itemKey ? { itemKey } : {},
    collaboratorId,
    ...collaboratorName ? { collaboratorName } : {},
    ...sessionLink ? { sessionLink } : {},
    ...isNestedSession !== void 0 ? { isNestedSession } : {},
    ...skillName ? { skillName } : {},
    ...startedForSkill ? { startedForSkill } : {},
    summary,
    ...run ? { run } : {},
    ...body ? { body } : {},
    ...choices ? { choices } : {},
    ...fields ? { fields } : {},
    ...wait ? { wait } : {},
    allowReply,
    createdAt: existingCreatedAt ?? now3,
    updatedAt: now3
  };
  kept.push(notification);
  const trimmed = kept.length > MAX_STORED_NOTIFICATIONS ? kept.slice(kept.length - MAX_STORED_NOTIFICATIONS) : kept;
  return {
    doc: {
      format: NOTIFICATIONS_FORMAT,
      version: NOTIFICATIONS_VERSION,
      seq: nextSeq,
      notifications: trimmed
    },
    notification
  };
}
function applyDismissNotifications(doc, input) {
  const id = cleanSingleLine(input?.id) || void 0;
  const expectedSeq = typeof input?.expectedSeq === "number" && Number.isInteger(input.expectedSeq) && input.expectedSeq >= 0 ? input.expectedSeq : void 0;
  const hasIdsParam = input?.ids !== void 0;
  const idSet = Array.isArray(input?.ids) ? new Set(input.ids.map((v) => cleanSingleLine(v)).filter(Boolean)) : void 0;
  if (hasIdsParam && (!idSet || idSet.size === 0)) {
    return { doc, dismissedIds: [] };
  }
  const hasEntriesParam = input?.entries !== void 0;
  let entrySeqMap;
  if (Array.isArray(input?.entries)) {
    entrySeqMap = /* @__PURE__ */ new Map();
    for (const entry of input.entries) {
      const eid = cleanSingleLine(entry?.id);
      if (!eid) continue;
      if (typeof entry?.seq === "number" && Number.isInteger(entry.seq) && entry.seq >= 0) {
        entrySeqMap.set(eid, entry.seq);
      }
    }
  }
  if (hasEntriesParam && (!entrySeqMap || entrySeqMap.size === 0)) {
    return { doc, dismissedIds: [] };
  }
  const kind = input?.kind === "running" || input?.kind === "notification" ? input.kind : void 0;
  const uriKey = input?.nogginUri ? normalizeNotificationUri(input.nogginUri) : void 0;
  const collaboratorId = cleanSingleLine(input?.collaboratorId) || void 0;
  const hasItemFilter = input?.itemKey !== void 0;
  const itemKey = typeof input?.itemKey === "string" ? cleanSingleLine(input.itemKey) : "";
  if (!id && !(idSet && idSet.size > 0) && !(entrySeqMap && entrySeqMap.size > 0) && !uriKey && !collaboratorId && !kind) {
    return { doc, dismissedIds: [] };
  }
  const dismissedIds = [];
  const kept = [];
  for (const n of doc.notifications) {
    let matches = true;
    const entryKind = n.kind === "running" ? "running" : "notification";
    if (id && n.id !== id) matches = false;
    if (expectedSeq !== void 0 && n.seq !== expectedSeq) matches = false;
    if (idSet && !idSet.has(n.id)) matches = false;
    if (entrySeqMap && entrySeqMap.get(n.id) !== n.seq) matches = false;
    if (kind && entryKind !== kind) matches = false;
    if (uriKey && normalizeNotificationUri(n.nogginUri) !== uriKey) matches = false;
    if (collaboratorId && n.collaboratorId !== collaboratorId) matches = false;
    if (hasItemFilter && (n.itemKey ?? "") !== itemKey) matches = false;
    if (input?.keepWaiting && n.wait) matches = false;
    if (matches) dismissedIds.push(n.id);
    else kept.push(n);
  }
  if (dismissedIds.length === 0) {
    return { doc, dismissedIds: [] };
  }
  return {
    doc: {
      format: NOTIFICATIONS_FORMAT,
      version: NOTIFICATIONS_VERSION,
      seq: doc.seq + 1,
      notifications: kept
    },
    dismissedIds
  };
}
function applyPatchNotificationIdentity(doc, input) {
  const matchSet = new Set(
    (Array.isArray(input?.matchCollaboratorIds) ? input.matchCollaboratorIds : []).map((v) => cleanSingleLine(v)).filter(Boolean)
  );
  if (matchSet.size === 0) return { doc, updatedIds: [] };
  const nextCollabId = cleanSingleLine(input?.collaboratorId) || void 0;
  const nextCollabName = cleanSingleLine(input?.collaboratorName) || void 0;
  const nextSessionLink = cleanSingleLine(input?.sessionLink) || void 0;
  const nextIsNested = typeof input?.isNestedSession === "boolean" ? input.isNestedSession : void 0;
  if (!nextCollabId && !nextCollabName && !nextSessionLink && nextIsNested === void 0) {
    return { doc, updatedIds: [] };
  }
  let seq = doc.seq;
  const updatedIds = [];
  const nextList = [];
  for (const n of doc.notifications) {
    if (!matchSet.has(n.collaboratorId)) {
      nextList.push(n);
      continue;
    }
    const patchCollabId = nextCollabId && n.collaboratorId !== nextCollabId ? nextCollabId : void 0;
    const patchCollabName = nextCollabName && n.collaboratorName !== nextCollabName ? nextCollabName : void 0;
    const patchLink = nextSessionLink && !n.sessionLink ? nextSessionLink : void 0;
    const patchNested = nextIsNested !== void 0 && n.isNestedSession === void 0 ? nextIsNested : void 0;
    if (!patchCollabId && !patchCollabName && !patchLink && patchNested === void 0) {
      nextList.push(n);
      continue;
    }
    seq += 1;
    updatedIds.push(n.id);
    nextList.push({
      ...n,
      seq,
      ...patchCollabId ? { collaboratorId: patchCollabId } : {},
      ...patchCollabName ? { collaboratorName: patchCollabName } : {},
      ...patchLink ? { sessionLink: patchLink } : {},
      ...patchNested !== void 0 ? { isNestedSession: patchNested } : {}
    });
  }
  if (updatedIds.length === 0) return { doc, updatedIds: [] };
  return {
    doc: {
      format: NOTIFICATIONS_FORMAT,
      version: NOTIFICATIONS_VERSION,
      seq,
      notifications: nextList
    },
    updatedIds
  };
}
function latestHistoryTimestampMs(history, predicate) {
  if (!Array.isArray(history)) return Number.NaN;
  let latest = Number.NaN;
  for (const entry of history) {
    if (!entry || !predicate(entry)) continue;
    const ms = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : Number.NaN;
    if (Number.isFinite(ms) && (!Number.isFinite(latest) || ms > latest)) {
      latest = ms;
    }
  }
  return latest;
}
function findStaleItemNotificationIds(notifications, nogginUri, items, opts) {
  const targetUriKey = normalizeNotificationUri(nogginUri);
  if (!targetUriKey || notifications.length === 0) return [];
  const byKey = /* @__PURE__ */ new Map();
  for (const item of items) {
    if (!item || item.linkTo || !item.key) continue;
    byKey.set(item.key, item);
  }
  const staleIds = [];
  for (const n of notifications) {
    if (!n.itemKey) continue;
    if (normalizeNotificationUri(n.nogginUri) !== targetUriKey) continue;
    const item = byKey.get(n.itemKey);
    if (!item) {
      staleIds.push(n.id);
      continue;
    }
    if (n.kind === "running") continue;
    const notifMs = Date.parse(n.updatedAt || n.createdAt);
    if (item.archived === true) {
      if (opts?.justArchivedKeys?.has(n.itemKey)) {
        staleIds.push(n.id);
        continue;
      }
      let archivedMs = latestHistoryTimestampMs(
        item.history,
        (h) => h.kind === "archived" && h.archived === true
      );
      if (!Number.isFinite(archivedMs) && item.lastChangedAt) {
        archivedMs = Date.parse(item.lastChangedAt);
      }
      if (Number.isFinite(archivedMs) && Number.isFinite(notifMs) && archivedMs > notifMs) {
        staleIds.push(n.id);
        continue;
      }
    }
    if (item.status === "done") {
      const isArchiveRetryOnly = Array.isArray(n.choices) && n.choices.length > 0 && n.choices.every((c) => c.action === "archive_session");
      if (isArchiveRetryOnly) continue;
      if (opts?.justClosedKeys?.has(n.itemKey)) {
        staleIds.push(n.id);
        continue;
      }
      let closedMs = latestHistoryTimestampMs(
        item.history,
        (h) => h.kind === "status" && h.to === "done"
      );
      if (!Number.isFinite(closedMs) && item.lastChangedAt) {
        closedMs = Date.parse(item.lastChangedAt);
      }
      if (Number.isFinite(closedMs) && Number.isFinite(notifMs) && closedMs > notifMs) {
        staleIds.push(n.id);
      }
    }
  }
  return staleIds;
}
async function reconcileStaleItemNotifications(store, nogginUri, items, opts) {
  const current = store.list({ nogginUri });
  const ids = new Set(findStaleItemNotificationIds(current, nogginUri, items, opts));
  if (ids.size === 0) return { dismissedIds: [] };
  const entries = current.filter((n) => ids.has(n.id)).map((n) => ({ id: n.id, seq: n.seq }));
  return store.dismiss({ entries });
}
function filterNotifications(notifications, filter) {
  if (!filter) return [...notifications];
  const uriKey = filter.nogginUri ? normalizeNotificationUri(filter.nogginUri) : void 0;
  const collab = cleanSingleLine(filter.collaboratorId) || void 0;
  const itemKey = filter.itemKey !== void 0 ? cleanSingleLine(filter.itemKey) : void 0;
  return notifications.filter((n) => {
    if (uriKey && normalizeNotificationUri(n.nogginUri) !== uriKey) return false;
    if (collab && n.collaboratorId !== collab) return false;
    if (itemKey !== void 0 && (n.itemKey ?? "") !== itemKey) return false;
    return true;
  });
}
function createMemoryNotificationStore(initial = []) {
  let doc = sanitizeNotificationsDocument({
    format: NOTIFICATIONS_FORMAT,
    version: NOTIFICATIONS_VERSION,
    seq: initial.reduce((m, n) => Math.max(m, n.seq ?? 0), 0),
    notifications: initial
  });
  let queue = Promise.resolve();
  const listeners = /* @__PURE__ */ new Set();
  const emit = () => {
    const snap = [...doc.notifications];
    for (const fn of [...listeners]) {
      try {
        fn(snap);
      } catch {
      }
    }
  };
  const enqueue = (task) => {
    const next = queue.then(() => task());
    queue = next.catch(() => {
    });
    return next;
  };
  return {
    list(filter) {
      return filterNotifications(doc.notifications, filter);
    },
    get(id) {
      return doc.notifications.find((n) => n.id === id) ?? null;
    },
    post(input) {
      return enqueue(() => {
        const res = applyPostNotification(doc, input);
        if (res.doc !== doc) {
          doc = res.doc;
          emit();
        }
        return res.notification;
      });
    },
    dismiss(input) {
      return enqueue(() => {
        const res = applyDismissNotifications(doc, input);
        if (res.dismissedIds.length > 0) {
          doc = res.doc;
          emit();
        }
        return { dismissedIds: res.dismissedIds };
      });
    },
    patchIdentity(input) {
      return enqueue(() => {
        const res = applyPatchNotificationIdentity(doc, input);
        if (res.updatedIds.length > 0) {
          doc = res.doc;
          emit();
        }
        return { updatedIds: res.updatedIds };
      });
    },
    mutate(change) {
      return enqueue(() => {
        const res = change(doc);
        if (res.doc !== doc) {
          doc = res.doc;
          emit();
        }
        return res.result;
      });
    },
    onDidChange(listener) {
      listeners.add(listener);
      return { dispose: () => {
        listeners.delete(listener);
      } };
    },
    dispose() {
      listeners.clear();
    }
  };
}
var NOTIFICATIONS_FORMAT, NOTIFICATIONS_VERSION, MAX_STORED_NOTIFICATIONS, MAX_NOTIFICATION_CHOICES, VALID_ACTIONS, BUILT_IN_NOTIFICATION_ACTIONS, FIELD_TYPES, hasOptions, asRecord, isAnswer;
var init_notifications = __esm({
  "settings/src/notifications.ts"() {
    "use strict";
    init_normalize();
    NOTIFICATIONS_FORMAT = "noggin-notifications";
    NOTIFICATIONS_VERSION = 1;
    MAX_STORED_NOTIFICATIONS = 200;
    MAX_NOTIFICATION_CHOICES = 6;
    VALID_ACTIONS = /* @__PURE__ */ new Set([
      "reply",
      "close_item",
      "archive_session",
      "close_and_archive"
    ]);
    BUILT_IN_NOTIFICATION_ACTIONS = {
      close_item: {
        label: "Done",
        description: "Mark this item done"
      },
      archive_session: {
        label: "Archive",
        description: "Archive the chat that sent this",
        mainChatDescription: "Archive the chat that sent this, and any chats nested under it"
      },
      close_and_archive: {
        label: "Done & Archive",
        description: "Mark this item done, then archive the chat that sent this",
        mainChatDescription: "Mark this item done, then archive the chat that sent this and any chats nested under it"
      }
    };
    FIELD_TYPES = /* @__PURE__ */ new Set(["select", "multiselect", "boolean", "text", "number"]);
    hasOptions = (type) => type === "select" || type === "multiselect";
    asRecord = (raw) => raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    isAnswer = (raw) => {
      const rec = raw;
      return typeof rec?.id === "string" && typeof rec.updatedAt === "string";
    };
  }
});

// settings/src/state-db.ts
var state_db_exports = {};
__export(state_db_exports, {
  StateDbError: () => StateDbError,
  defaultStateDbPath: () => defaultStateDbPath,
  openStateDb: () => openStateDb
});
import fs4 from "node:fs";
import os3 from "node:os";
import path4 from "node:path";
function defaultStateDbPath(env = process.env) {
  const home = env.NOGGIN_HOME?.trim() || path4.join(os3.homedir(), ".noggin");
  return path4.resolve(home, "state.db");
}
function fileId2(file) {
  const stat = fs4.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat ? `${stat.dev}:${stat.ino}` : null;
}
function parseJson(text) {
  try {
    return JSON.parse(String(text));
  } catch {
    return null;
  }
}
function writeJsonRows(db, { table, column }, before, after) {
  const old = new Map(before.map((row) => [row.id, JSON.stringify(row)]));
  const put = db.prepare(`INSERT INTO ${table} (id, ${column}) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET ${column} = excluded.${column}`);
  for (const row of after) {
    const text = JSON.stringify(row);
    if (old.get(row.id) !== text) put.run(row.id, text);
    old.delete(row.id);
  }
  const remove = db.prepare(`DELETE FROM ${table} WHERE id = ?`);
  for (const id of old.keys()) remove.run(id);
}
function isArchiveRequest(raw) {
  const r = raw;
  return typeof r?.id === "string" && typeof r.chat === "string" && Number.isFinite(r.requestedAt) && Array.isArray(r.refusedBy);
}
function isCollaboratorDetails(raw) {
  const r = raw;
  return typeof r?.id === "string" && Number.isFinite(Date.parse(String(r.seenAt)));
}
function openStateDb({ path: givenPath, onError = () => {
}, busyTimeoutMs = BUSY_TIMEOUT_MS } = {}) {
  const file = path4.resolve(givenPath ?? defaultStateDbPath());
  const views = /* @__PURE__ */ new Set();
  const chats = /* @__PURE__ */ new Map();
  let connection = null;
  let seenVersion = null;
  let pollTimer = null;
  let isDisposed = false;
  function disconnect() {
    if (!connection) return;
    const { db } = connection;
    connection = null;
    seenVersion = null;
    try {
      db.close();
    } catch {
    }
  }
  function connect({ create = false } = {}) {
    if (isDisposed) throw new StateDbError("closed", `noggin has closed ${file}.`);
    let id = fileId2(file);
    if (connection && connection.id === id) return connection.db;
    disconnect();
    if (id === null) {
      if (!create) return null;
      fs4.mkdirSync(path4.dirname(file), { recursive: true });
      try {
        fs4.closeSync(fs4.openSync(file, "wx", 384));
      } catch (error2) {
        if (error2.code !== "EEXIST") throw error2;
      }
      id = fileId2(file);
    }
    connection = { db: openDatabase(file), id };
    return connection.db;
  }
  function hasLayout(db) {
    const version2 = db.prepare("PRAGMA user_version").get()?.user_version;
    if (version2 === LAYOUT_VERSION) return true;
    if (version2 === 0 && db.prepare("SELECT count(*) AS n FROM sqlite_schema").get()?.n === 0) return false;
    throw startAgain(`it has a different layout (${String(version2)}, and this noggin uses ${LAYOUT_VERSION})`);
  }
  function startAgain(why, cause) {
    return new StateDbError("damaged", `noggin can't use ${file}: ${why}. Close noggin everywhere (every chat and app), then delete that file. Your noggins and settings aren't in it.`, cause);
  }
  function explain(error2) {
    if (error2 instanceof StateDbError) return error2;
    if (isDamaged(error2)) return startAgain("it's damaged", error2);
    const reason = error2 instanceof Error ? error2.message : String(error2);
    return new StateDbError("unusable", `noggin can't use ${file}: ${reason}`, error2);
  }
  const tooBusy = (ms) => new StateDbError("busy", `Other noggin processes have kept ${file} busy for ${Math.round(ms / 1e3)} seconds.`);
  function readNow(view) {
    if (connection?.db.isTransaction) return view.table.read(connection.db);
    let state = view.table.empty;
    try {
      const db = connect();
      if (db) {
        db.exec("BEGIN");
        try {
          if (hasLayout(db)) state = view.table.read(db);
        } finally {
          if (db.isTransaction) db.exec("ROLLBACK");
        }
      }
    } catch (error2) {
      if (!isBusy(error2)) disconnect();
      throw error2;
    }
    view.last = state;
    view.reported = null;
    return state;
  }
  function read(view) {
    try {
      return readNow(view);
    } catch (error2) {
      if (!isBusy(error2)) reportOnce(view, explain(error2));
      return view.last;
    }
  }
  function reportOnce(view, error2) {
    const isNews = ![...views].some((v) => v.reported === error2.message);
    view.reported = error2.message;
    if (isNews && !isDisposed) onError(error2);
  }
  async function readWhenFree(view, timeoutMs = busyTimeoutMs) {
    const deadline = now2() + timeoutMs;
    for (; ; ) {
      try {
        return readNow(view);
      } catch (error2) {
        if (!isBusy(error2)) throw explain(error2);
        if (now2() >= deadline) throw tooBusy(timeoutMs);
      }
      await pause();
    }
  }
  async function whenLocked(timeoutMs, deadline, work) {
    let deniedSince = null;
    for (; ; ) {
      if (now2() >= deadline) throw tooBusy(timeoutMs);
      let locked = null;
      try {
        const db = connect({ create: true });
        db.exec("BEGIN EXCLUSIVE");
        if (fileId2(file) === connection.id) {
          if (!hasLayout(db)) db.exec(LAYOUT);
          locked = db;
        } else {
          disconnect();
        }
      } catch (error2) {
        if (!isBusy(error2)) {
          disconnect();
          deniedSince ??= now2();
          const mayPass = process.platform === "win32" && (isCantOpen(error2) || WINDOWS_PASSING_CODES2.has(error2.code ?? ""));
          if (!mayPass || now2() - deniedSince >= DENIED_GRACE_MS2) throw explain(error2);
        }
      }
      if (locked && now2() < deadline) return work(locked);
      if (locked) undo(locked);
      await pause(file);
    }
  }
  function undo(db) {
    try {
      if (db.isTransaction) db.exec("ROLLBACK");
    } catch {
      disconnect();
    }
  }
  async function mutate(view, change, timeoutMs = busyTimeoutMs) {
    const deadline = now2() + timeoutMs;
    const endTurn = await takeTurn(file, deadline);
    if (!endTurn) throw tooBusy(timeoutMs);
    try {
      return await whenLocked(timeoutMs, deadline, (db) => makeChange(db, view, change));
    } finally {
      endTurn();
    }
  }
  function makeChange(db, view, change) {
    let outcome;
    let before;
    try {
      before = view.table.read(db);
    } catch (error2) {
      undo(db);
      disconnect();
      throw explain(error2);
    }
    try {
      outcome = change(before, db);
    } catch (error2) {
      undo(db);
      throw error2;
    }
    try {
      if (outcome.state !== before) view.table.write(db, before, outcome.state);
      db.exec("COMMIT");
    } catch (error2) {
      undo(db);
      disconnect();
      throw explain(error2);
    }
    view.last = outcome.state;
    tell(view, outcome.state);
    return outcome.result;
  }
  function tell(view, state) {
    if (view.listeners.size === 0) return;
    const json = JSON.stringify(view.table.visible(state));
    if (json === view.told) return;
    view.told = json;
    for (const listener of [...view.listeners]) {
      try {
        listener(state);
      } catch (error2) {
        onError(error2 instanceof Error ? error2 : new Error(String(error2)));
      }
    }
  }
  function poll() {
    let version2 = null;
    try {
      version2 = connect()?.prepare("PRAGMA data_version").get()?.data_version ?? "no file";
      if (version2 === seenVersion) return;
    } catch (error2) {
      if (isBusy(error2)) return;
      disconnect();
    }
    let isUpToDate = version2 !== null;
    for (const view of views) {
      if (view.listeners.size === 0) continue;
      try {
        tell(view, readNow(view));
      } catch (error2) {
        isUpToDate = false;
        if (!isBusy(error2)) reportOnce(view, explain(error2));
      }
    }
    if (isUpToDate) seenVersion = version2;
  }
  function listen(view, listener) {
    if (view.listeners.size === 0) {
      try {
        view.told = JSON.stringify(view.table.visible(readNow(view)));
      } catch (error2) {
        view.told = null;
        seenVersion = null;
        if (!isBusy(error2)) reportOnce(view, explain(error2));
      }
    }
    view.listeners.add(listener);
    if (!pollTimer && !isDisposed) {
      pollTimer = setInterval(poll, POLL_MS);
      pollTimer.unref();
    }
    return {
      dispose() {
        view.listeners.delete(listener);
        stopPollingIfIdle();
      }
    };
  }
  function stopPollingIfIdle() {
    if (!pollTimer || [...views].some((view) => view.listeners.size > 0)) return;
    clearInterval(pollTimer);
    pollTimer = null;
  }
  function viewOf(table) {
    const view = { table, listeners: /* @__PURE__ */ new Set(), last: table.empty, told: null, reported: null };
    views.add(view);
    return view;
  }
  const cardsView = viewOf(cardsTable);
  const mutateCards = (change) => mutate(cardsView, (before) => {
    const { doc, result } = change(before);
    if (doc === before) return { state: before, result };
    const after = sanitizeNotificationsDocument(doc);
    const alreadyThere = new Set(before.notifications.map((n) => n.nogginUri));
    for (const { nogginUri } of after.notifications) {
      if (!alreadyThere.has(nogginUri)) requireNogginUri(nogginUri);
    }
    return { state: after, result };
  });
  const cards = {
    list: (filter) => filterNotifications(read(cardsView).notifications, filter),
    get: (id) => read(cardsView).notifications.find((n) => n.id === id) ?? null,
    post: (input) => mutateCards((doc) => {
      const { doc: next, notification } = applyPostNotification(doc, input);
      return { doc: next, result: notification };
    }),
    dismiss: (input) => mutateCards((doc) => {
      const { doc: next, dismissedIds } = applyDismissNotifications(doc, input);
      return { doc: next, result: { dismissedIds } };
    }),
    patchIdentity: (input) => mutateCards((doc) => {
      const { doc: next, updatedIds } = applyPatchNotificationIdentity(doc, input);
      return { doc: next, result: { updatedIds } };
    }),
    mutate: mutateCards,
    onDidChange: (listener) => listen(cardsView, (doc) => listener([...doc.notifications])),
    async whenRead(timeoutMs) {
      await readWhenFree(cardsView, timeoutMs);
    },
    dispose() {
      cardsView.listeners.clear();
      stopPollingIfIdle();
    }
  };
  const requestsView = viewOf(archiveRequestsTable);
  const archiveRequests = {
    list: () => [...read(requestsView)],
    mutate: (change) => mutate(requestsView, (before) => {
      const { requests, result } = change(before);
      return { state: requests, result };
    }),
    onDidChange: (listener) => listen(requestsView, () => listener())
  };
  const collaboratorsView = viewOf(collaboratorsTable);
  let savesUnderway = 0;
  const collaborators = {
    list: () => [...read(collaboratorsView)],
    async save(id, changes) {
      if (changes.reading) requireNogginUri(changes.reading.nogginUri);
      const apply = (rows) => applyCollaboratorChanges(rows, id, changes);
      if (savesUnderway === 0) {
        const rows = read(collaboratorsView);
        if (apply(rows) === rows) return;
      }
      savesUnderway += 1;
      try {
        await mutate(collaboratorsView, (rows) => ({ state: apply(rows), result: void 0 }));
      } finally {
        savesUnderway -= 1;
      }
    },
    onDidChange: (listener) => listen(collaboratorsView, () => listener())
  };
  function openChat(conversation) {
    const view = viewOf(chatTable(conversation));
    const withNoggin = (chat, uri) => {
      if (chat?.nogginUri === uri) return chat;
      return { ...chat ?? NEW_CHAT, nogginUri: uri, openedAt: Date.now() };
    };
    return {
      read: () => read(view),
      whenRead: (timeoutMs) => readWhenFree(view, timeoutMs),
      async setNoggin(uri) {
        if (uri !== "") requireNogginUri(uri);
        await mutate(view, (chat) => ({ state: withNoggin(chat, uri), result: void 0 }));
      },
      async setFirstNoggin({ hostSessionId = null, fallbackUri = null, timeoutMs }) {
        if (fallbackUri) requireNogginUri(fallbackUri);
        return mutate(view, (chat, db) => {
          if (chat && chat.nogginUri !== null) return { state: chat, result: chat.nogginUri };
          const main = db.prepare(`
            SELECT noggin_uri FROM chats
            WHERE host_session = ? AND is_main = 1 AND noggin_uri <> '' AND conversation <> ?
            ORDER BY opened_at DESC LIMIT 1
          `).get(hostSessionId ?? chat?.hostSessionId ?? null, conversation);
          const uri = main?.noggin_uri ?? fallbackUri;
          return { state: uri ? withNoggin(chat, uri) : chat, result: uri || null };
        }, timeoutMs);
      },
      async setHostChat({ hostChatId, hostSessionId, isMain }) {
        const isSame = (chat) => chat?.hostChatId === hostChatId && chat.hostSessionId === hostSessionId && chat.isMain === isMain;
        if (isSame(read(view))) return;
        await mutate(view, (chat) => ({
          state: isSame(chat) ? chat : { ...chat ?? NEW_CHAT, hostChatId, hostSessionId, isMain },
          result: void 0
        }));
      },
      onDidChange: (listener) => listen(view, listener)
    };
  }
  return {
    path: file,
    cards,
    archiveRequests,
    collaborators,
    chat(conversation) {
      let chat = chats.get(conversation);
      if (!chat) {
        chat = openChat(conversation);
        chats.set(conversation, chat);
      }
      return chat;
    },
    dispose() {
      isDisposed = true;
      for (const view of views) view.listeners.clear();
      stopPollingIfIdle();
      disconnect();
    }
  };
}
function requireNogginUri(uri) {
  if (!isNogginUri(uri)) throw new Error(`a noggin's URI is needed here, not '${uri}'`);
}
var LAYOUT_VERSION, LAYOUT, COLLABORATORS_LAYOUT, BUSY_TIMEOUT_MS, POLL_MS, DENIED_GRACE_MS2, WINDOWS_PASSING_CODES2, StateDbError, now2, cardsTable, archiveRequestsTable, collaboratorsTable, NEW_CHAT, chatTable;
var init_state_db = __esm({
  "settings/src/state-db.ts"() {
    "use strict";
    init_sqlite();
    init_collaborators();
    init_normalize();
    init_notifications();
    LAYOUT_VERSION = 1;
    LAYOUT = `
  CREATE TABLE cards (id TEXT PRIMARY KEY, card TEXT NOT NULL) STRICT;
  CREATE TABLE chats (
    conversation TEXT PRIMARY KEY,
    noggin_uri   TEXT,
    opened_at    INTEGER,
    host_chat    TEXT,
    host_session TEXT,
    is_main      INTEGER
  ) STRICT;
  CREATE TABLE archive_requests (id TEXT PRIMARY KEY, request TEXT NOT NULL) STRICT;
  CREATE TABLE counters (name TEXT PRIMARY KEY, value INTEGER NOT NULL) STRICT;
  PRAGMA user_version = ${LAYOUT_VERSION};
`;
    COLLABORATORS_LAYOUT = "CREATE TABLE IF NOT EXISTS collaborators (id TEXT PRIMARY KEY, details TEXT NOT NULL) STRICT";
    BUSY_TIMEOUT_MS = 3e4;
    POLL_MS = 250;
    DENIED_GRACE_MS2 = 1e3;
    WINDOWS_PASSING_CODES2 = /* @__PURE__ */ new Set(["EPERM", "EBUSY", "EACCES"]);
    StateDbError = class extends Error {
      code;
      constructor(code, message, cause) {
        super(message, cause ? { cause } : void 0);
        this.name = "StateDbError";
        this.code = code;
      }
    };
    now2 = () => performance.now();
    cardsTable = {
      empty: emptyNotificationsDocument(),
      read: (db) => sanitizeNotificationsDocument({
        format: NOTIFICATIONS_FORMAT,
        version: NOTIFICATIONS_VERSION,
        seq: db.prepare("SELECT value FROM counters WHERE name = 'cards'").get()?.value,
        notifications: db.prepare("SELECT id, card FROM cards").all().map(({ id, card }) => ({ ...parseJson(card), id }))
      }),
      write(db, before, after) {
        writeJsonRows(db, { table: "cards", column: "card" }, before.notifications, after.notifications);
        if (after.seq !== before.seq) {
          db.prepare("INSERT INTO counters (name, value) VALUES ('cards', ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value").run(after.seq);
        }
      },
      visible: (doc) => doc.notifications
    };
    archiveRequestsTable = {
      empty: [],
      read: (db) => db.prepare("SELECT id, request FROM archive_requests ORDER BY rowid").all().map(({ id, request }) => ({ ...parseJson(request), id })).filter(isArchiveRequest),
      write: (db, before, after) => writeJsonRows(db, { table: "archive_requests", column: "request" }, before, after),
      visible: (requests) => requests
    };
    collaboratorsTable = {
      empty: [],
      read(db) {
        if (!db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'collaborators'").get()) return [];
        return db.prepare("SELECT id, details FROM collaborators ORDER BY rowid").all().map(({ id, details }) => ({ ...parseJson(details), id })).filter(isCollaboratorDetails);
      },
      write(db, before, after) {
        db.exec(COLLABORATORS_LAYOUT);
        writeJsonRows(db, { table: "collaborators", column: "details" }, before, after);
      },
      visible: (collaborators) => collaborators
    };
    NEW_CHAT = { nogginUri: null, openedAt: null, hostChatId: null, hostSessionId: null, isMain: null };
    chatTable = (conversation) => ({
      empty: null,
      read(db) {
        const row = db.prepare("SELECT * FROM chats WHERE conversation = ?").get(conversation);
        if (!row) return null;
        return {
          nogginUri: row.noggin_uri,
          openedAt: row.opened_at,
          hostChatId: row.host_chat,
          hostSessionId: row.host_session,
          isMain: row.is_main === null ? null : row.is_main === 1
        };
      },
      write(db, before, after) {
        if (!after || JSON.stringify(before) === JSON.stringify(after)) return;
        db.prepare(`
      INSERT INTO chats (conversation, noggin_uri, opened_at, host_chat, host_session, is_main) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (conversation) DO UPDATE SET noggin_uri = excluded.noggin_uri, opened_at = excluded.opened_at,
        host_chat = excluded.host_chat, host_session = excluded.host_session, is_main = excluded.is_main
    `).run(
          conversation,
          after.nogginUri,
          after.openedAt,
          after.hostChatId,
          after.hostSessionId,
          after.isMain === null ? null : Number(after.isMain)
        );
      },
      visible: (chat) => chat
    });
  }
});

// mcp/node_modules/zod/v4/core/core.js
var _a;
// @__NO_SIDE_EFFECTS__
function $constructor(name, initializer3, params) {
  function init(inst, def) {
    if (!inst._zod) {
      Object.defineProperty(inst, "_zod", {
        value: {
          def,
          constr: _,
          traits: /* @__PURE__ */ new Set()
        },
        enumerable: false
      });
    }
    if (inst._zod.traits.has(name)) {
      return;
    }
    inst._zod.traits.add(name);
    initializer3(inst, def);
    const proto = _.prototype;
    const keys = Object.keys(proto);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if (!(k in inst)) {
        inst[k] = proto[k].bind(inst);
      }
    }
  }
  const Parent = params?.Parent ?? Object;
  class Definition extends Parent {
  }
  Object.defineProperty(Definition, "name", { value: name });
  function _(def) {
    var _a3;
    const inst = params?.Parent ? new Definition() : this;
    init(inst, def);
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    for (const fn of inst._zod.deferred) {
      fn();
    }
    return inst;
  }
  Object.defineProperty(_, "init", { value: init });
  Object.defineProperty(_, Symbol.hasInstance, {
    value: (inst) => {
      if (params?.Parent && inst instanceof params.Parent)
        return true;
      return inst?._zod?.traits?.has(name);
    }
  });
  Object.defineProperty(_, "name", { value: name });
  return _;
}
var $brand = Symbol("zod_brand");
var $ZodAsyncError = class extends Error {
  constructor() {
    super(`Encountered Promise during synchronous parse. Use .parseAsync() instead.`);
  }
};
var $ZodEncodeError = class extends Error {
  constructor(name) {
    super(`Encountered unidirectional transform during encode: ${name}`);
    this.name = "ZodEncodeError";
  }
};
(_a = globalThis).__zod_globalConfig ?? (_a.__zod_globalConfig = {});
var globalConfig = globalThis.__zod_globalConfig;
function config(newConfig) {
  if (newConfig)
    Object.assign(globalConfig, newConfig);
  return globalConfig;
}

// mcp/node_modules/zod/v4/core/util.js
var util_exports = {};
__export(util_exports, {
  BIGINT_FORMAT_RANGES: () => BIGINT_FORMAT_RANGES,
  Class: () => Class,
  NUMBER_FORMAT_RANGES: () => NUMBER_FORMAT_RANGES,
  aborted: () => aborted,
  allowsEval: () => allowsEval,
  assert: () => assert,
  assertEqual: () => assertEqual,
  assertIs: () => assertIs,
  assertNever: () => assertNever,
  assertNotEqual: () => assertNotEqual,
  assignProp: () => assignProp,
  base64ToUint8Array: () => base64ToUint8Array,
  base64urlToUint8Array: () => base64urlToUint8Array,
  cached: () => cached,
  captureStackTrace: () => captureStackTrace,
  cleanEnum: () => cleanEnum,
  cleanRegex: () => cleanRegex,
  clone: () => clone,
  cloneDef: () => cloneDef,
  createTransparentProxy: () => createTransparentProxy,
  defineLazy: () => defineLazy,
  esc: () => esc,
  escapeRegex: () => escapeRegex,
  explicitlyAborted: () => explicitlyAborted,
  extend: () => extend,
  finalizeIssue: () => finalizeIssue,
  floatSafeRemainder: () => floatSafeRemainder,
  getElementAtPath: () => getElementAtPath,
  getEnumValues: () => getEnumValues,
  getLengthableOrigin: () => getLengthableOrigin,
  getParsedType: () => getParsedType,
  getSizableOrigin: () => getSizableOrigin,
  hexToUint8Array: () => hexToUint8Array,
  isObject: () => isObject,
  isPlainObject: () => isPlainObject,
  issue: () => issue,
  joinValues: () => joinValues,
  jsonStringifyReplacer: () => jsonStringifyReplacer,
  merge: () => merge,
  mergeDefs: () => mergeDefs,
  normalizeParams: () => normalizeParams,
  nullish: () => nullish,
  numKeys: () => numKeys,
  objectClone: () => objectClone,
  omit: () => omit,
  optionalKeys: () => optionalKeys,
  parsedType: () => parsedType,
  partial: () => partial,
  pick: () => pick,
  prefixIssues: () => prefixIssues,
  primitiveTypes: () => primitiveTypes,
  promiseAllObject: () => promiseAllObject,
  propertyKeyTypes: () => propertyKeyTypes,
  randomString: () => randomString,
  required: () => required,
  safeExtend: () => safeExtend,
  shallowClone: () => shallowClone,
  slugify: () => slugify,
  stringifyPrimitive: () => stringifyPrimitive,
  uint8ArrayToBase64: () => uint8ArrayToBase64,
  uint8ArrayToBase64url: () => uint8ArrayToBase64url,
  uint8ArrayToHex: () => uint8ArrayToHex,
  unwrapMessage: () => unwrapMessage
});
function assertEqual(val) {
  return val;
}
function assertNotEqual(val) {
  return val;
}
function assertIs(_arg) {
}
function assertNever(_x) {
  throw new Error("Unexpected value in exhaustive check");
}
function assert(_) {
}
function getEnumValues(entries) {
  const numericValues = Object.values(entries).filter((v) => typeof v === "number");
  const values = Object.entries(entries).filter(([k, _]) => numericValues.indexOf(+k) === -1).map(([_, v]) => v);
  return values;
}
function joinValues(array2, separator = "|") {
  return array2.map((val) => stringifyPrimitive(val)).join(separator);
}
function jsonStringifyReplacer(_, value) {
  if (typeof value === "bigint")
    return value.toString();
  return value;
}
function cached(getter) {
  const set = false;
  return {
    get value() {
      if (!set) {
        const value = getter();
        Object.defineProperty(this, "value", { value });
        return value;
      }
      throw new Error("cached value already set");
    }
  };
}
function nullish(input) {
  return input === null || input === void 0;
}
function cleanRegex(source) {
  const start = source.startsWith("^") ? 1 : 0;
  const end = source.endsWith("$") ? source.length - 1 : source.length;
  return source.slice(start, end);
}
function floatSafeRemainder(val, step) {
  const ratio = val / step;
  const roundedRatio = Math.round(ratio);
  const tolerance = Number.EPSILON * Math.max(Math.abs(ratio), 1);
  if (Math.abs(ratio - roundedRatio) < tolerance)
    return 0;
  return ratio - roundedRatio;
}
var EVALUATING = /* @__PURE__ */ Symbol("evaluating");
function defineLazy(object3, key, getter) {
  let value = void 0;
  Object.defineProperty(object3, key, {
    get() {
      if (value === EVALUATING) {
        return void 0;
      }
      if (value === void 0) {
        value = EVALUATING;
        value = getter();
      }
      return value;
    },
    set(v) {
      Object.defineProperty(object3, key, {
        value: v
        // configurable: true,
      });
    },
    configurable: true
  });
}
function objectClone(obj) {
  return Object.create(Object.getPrototypeOf(obj), Object.getOwnPropertyDescriptors(obj));
}
function assignProp(target, prop, value) {
  Object.defineProperty(target, prop, {
    value,
    writable: true,
    enumerable: true,
    configurable: true
  });
}
function mergeDefs(...defs) {
  const mergedDescriptors = {};
  for (const def of defs) {
    const descriptors = Object.getOwnPropertyDescriptors(def);
    Object.assign(mergedDescriptors, descriptors);
  }
  return Object.defineProperties({}, mergedDescriptors);
}
function cloneDef(schema) {
  return mergeDefs(schema._zod.def);
}
function getElementAtPath(obj, path6) {
  if (!path6)
    return obj;
  return path6.reduce((acc, key) => acc?.[key], obj);
}
function promiseAllObject(promisesObj) {
  const keys = Object.keys(promisesObj);
  const promises = keys.map((key) => promisesObj[key]);
  return Promise.all(promises).then((results) => {
    const resolvedObj = {};
    for (let i = 0; i < keys.length; i++) {
      resolvedObj[keys[i]] = results[i];
    }
    return resolvedObj;
  });
}
function randomString(length = 10) {
  const chars = "abcdefghijklmnopqrstuvwxyz";
  let str = "";
  for (let i = 0; i < length; i++) {
    str += chars[Math.floor(Math.random() * chars.length)];
  }
  return str;
}
function esc(str) {
  return JSON.stringify(str);
}
function slugify(input) {
  return input.toLowerCase().trim().replace(/[^\w\s-]/g, "").replace(/[\s_-]+/g, "-").replace(/^-+|-+$/g, "");
}
var captureStackTrace = "captureStackTrace" in Error ? Error.captureStackTrace : (..._args) => {
};
function isObject(data) {
  return typeof data === "object" && data !== null && !Array.isArray(data);
}
var allowsEval = /* @__PURE__ */ cached(() => {
  if (globalConfig.jitless) {
    return false;
  }
  if (typeof navigator !== "undefined" && navigator?.userAgent?.includes("Cloudflare")) {
    return false;
  }
  try {
    const F = Function;
    new F("");
    return true;
  } catch (_) {
    return false;
  }
});
function isPlainObject(o) {
  if (isObject(o) === false)
    return false;
  const ctor = o.constructor;
  if (ctor === void 0)
    return true;
  if (typeof ctor !== "function")
    return true;
  const prot = ctor.prototype;
  if (isObject(prot) === false)
    return false;
  if (Object.prototype.hasOwnProperty.call(prot, "isPrototypeOf") === false) {
    return false;
  }
  return true;
}
function shallowClone(o) {
  if (isPlainObject(o))
    return { ...o };
  if (Array.isArray(o))
    return [...o];
  if (o instanceof Map)
    return new Map(o);
  if (o instanceof Set)
    return new Set(o);
  return o;
}
function numKeys(data) {
  let keyCount = 0;
  for (const key in data) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      keyCount++;
    }
  }
  return keyCount;
}
var getParsedType = (data) => {
  const t = typeof data;
  switch (t) {
    case "undefined":
      return "undefined";
    case "string":
      return "string";
    case "number":
      return Number.isNaN(data) ? "nan" : "number";
    case "boolean":
      return "boolean";
    case "function":
      return "function";
    case "bigint":
      return "bigint";
    case "symbol":
      return "symbol";
    case "object":
      if (Array.isArray(data)) {
        return "array";
      }
      if (data === null) {
        return "null";
      }
      if (data.then && typeof data.then === "function" && data.catch && typeof data.catch === "function") {
        return "promise";
      }
      if (typeof Map !== "undefined" && data instanceof Map) {
        return "map";
      }
      if (typeof Set !== "undefined" && data instanceof Set) {
        return "set";
      }
      if (typeof Date !== "undefined" && data instanceof Date) {
        return "date";
      }
      if (typeof File !== "undefined" && data instanceof File) {
        return "file";
      }
      return "object";
    default:
      throw new Error(`Unknown data type: ${t}`);
  }
};
var propertyKeyTypes = /* @__PURE__ */ new Set(["string", "number", "symbol"]);
var primitiveTypes = /* @__PURE__ */ new Set([
  "string",
  "number",
  "bigint",
  "boolean",
  "symbol",
  "undefined"
]);
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function clone(inst, def, params) {
  const cl = new inst._zod.constr(def ?? inst._zod.def);
  if (!def || params?.parent)
    cl._zod.parent = inst;
  return cl;
}
function normalizeParams(_params) {
  const params = _params;
  if (!params)
    return {};
  if (typeof params === "string")
    return { error: () => params };
  if (params?.message !== void 0) {
    if (params?.error !== void 0)
      throw new Error("Cannot specify both `message` and `error` params");
    params.error = params.message;
  }
  delete params.message;
  if (typeof params.error === "string")
    return { ...params, error: () => params.error };
  return params;
}
function createTransparentProxy(getter) {
  let target;
  return new Proxy({}, {
    get(_, prop, receiver) {
      target ?? (target = getter());
      return Reflect.get(target, prop, receiver);
    },
    set(_, prop, value, receiver) {
      target ?? (target = getter());
      return Reflect.set(target, prop, value, receiver);
    },
    has(_, prop) {
      target ?? (target = getter());
      return Reflect.has(target, prop);
    },
    deleteProperty(_, prop) {
      target ?? (target = getter());
      return Reflect.deleteProperty(target, prop);
    },
    ownKeys(_) {
      target ?? (target = getter());
      return Reflect.ownKeys(target);
    },
    getOwnPropertyDescriptor(_, prop) {
      target ?? (target = getter());
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
    defineProperty(_, prop, descriptor) {
      target ?? (target = getter());
      return Reflect.defineProperty(target, prop, descriptor);
    }
  });
}
function stringifyPrimitive(value) {
  if (typeof value === "bigint")
    return value.toString() + "n";
  if (typeof value === "string")
    return `"${value}"`;
  return `${value}`;
}
function optionalKeys(shape) {
  return Object.keys(shape).filter((k) => {
    return shape[k]._zod.optin === "optional" && shape[k]._zod.optout === "optional";
  });
}
var NUMBER_FORMAT_RANGES = {
  safeint: [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
  int32: [-2147483648, 2147483647],
  uint32: [0, 4294967295],
  float32: [-34028234663852886e22, 34028234663852886e22],
  float64: [-Number.MAX_VALUE, Number.MAX_VALUE]
};
var BIGINT_FORMAT_RANGES = {
  int64: [/* @__PURE__ */ BigInt("-9223372036854775808"), /* @__PURE__ */ BigInt("9223372036854775807")],
  uint64: [/* @__PURE__ */ BigInt(0), /* @__PURE__ */ BigInt("18446744073709551615")]
};
function pick(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".pick() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const newShape = {};
      for (const key in mask) {
        if (!(key in currDef.shape)) {
          throw new Error(`Unrecognized key: "${key}"`);
        }
        if (!mask[key])
          continue;
        newShape[key] = currDef.shape[key];
      }
      assignProp(this, "shape", newShape);
      return newShape;
    },
    checks: []
  });
  return clone(schema, def);
}
function omit(schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".omit() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const newShape = { ...schema._zod.def.shape };
      for (const key in mask) {
        if (!(key in currDef.shape)) {
          throw new Error(`Unrecognized key: "${key}"`);
        }
        if (!mask[key])
          continue;
        delete newShape[key];
      }
      assignProp(this, "shape", newShape);
      return newShape;
    },
    checks: []
  });
  return clone(schema, def);
}
function extend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to extend: expected a plain object");
  }
  const checks = schema._zod.def.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    const existingShape = schema._zod.def.shape;
    for (const key in shape) {
      if (Object.getOwnPropertyDescriptor(existingShape, key) !== void 0) {
        throw new Error("Cannot overwrite keys on object schemas containing refinements. Use `.safeExtend()` instead.");
      }
    }
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const _shape = { ...schema._zod.def.shape, ...shape };
      assignProp(this, "shape", _shape);
      return _shape;
    }
  });
  return clone(schema, def);
}
function safeExtend(schema, shape) {
  if (!isPlainObject(shape)) {
    throw new Error("Invalid input to safeExtend: expected a plain object");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const _shape = { ...schema._zod.def.shape, ...shape };
      assignProp(this, "shape", _shape);
      return _shape;
    }
  });
  return clone(schema, def);
}
function merge(a, b) {
  if (a._zod.def.checks?.length) {
    throw new Error(".merge() cannot be used on object schemas containing refinements. Use .safeExtend() instead.");
  }
  const def = mergeDefs(a._zod.def, {
    get shape() {
      const _shape = { ...a._zod.def.shape, ...b._zod.def.shape };
      assignProp(this, "shape", _shape);
      return _shape;
    },
    get catchall() {
      return b._zod.def.catchall;
    },
    checks: b._zod.def.checks ?? []
  });
  return clone(a, def);
}
function partial(Class2, schema, mask) {
  const currDef = schema._zod.def;
  const checks = currDef.checks;
  const hasChecks = checks && checks.length > 0;
  if (hasChecks) {
    throw new Error(".partial() cannot be used on object schemas containing refinements");
  }
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const oldShape = schema._zod.def.shape;
      const shape = { ...oldShape };
      if (mask) {
        for (const key in mask) {
          if (!(key in oldShape)) {
            throw new Error(`Unrecognized key: "${key}"`);
          }
          if (!mask[key])
            continue;
          shape[key] = Class2 ? new Class2({
            type: "optional",
            innerType: oldShape[key]
          }) : oldShape[key];
        }
      } else {
        for (const key in oldShape) {
          shape[key] = Class2 ? new Class2({
            type: "optional",
            innerType: oldShape[key]
          }) : oldShape[key];
        }
      }
      assignProp(this, "shape", shape);
      return shape;
    },
    checks: []
  });
  return clone(schema, def);
}
function required(Class2, schema, mask) {
  const def = mergeDefs(schema._zod.def, {
    get shape() {
      const oldShape = schema._zod.def.shape;
      const shape = { ...oldShape };
      if (mask) {
        for (const key in mask) {
          if (!(key in shape)) {
            throw new Error(`Unrecognized key: "${key}"`);
          }
          if (!mask[key])
            continue;
          shape[key] = new Class2({
            type: "nonoptional",
            innerType: oldShape[key]
          });
        }
      } else {
        for (const key in oldShape) {
          shape[key] = new Class2({
            type: "nonoptional",
            innerType: oldShape[key]
          });
        }
      }
      assignProp(this, "shape", shape);
      return shape;
    }
  });
  return clone(schema, def);
}
function aborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue !== true) {
      return true;
    }
  }
  return false;
}
function explicitlyAborted(x, startIndex = 0) {
  if (x.aborted === true)
    return true;
  for (let i = startIndex; i < x.issues.length; i++) {
    if (x.issues[i]?.continue === false) {
      return true;
    }
  }
  return false;
}
function prefixIssues(path6, issues) {
  return issues.map((iss) => {
    var _a3;
    (_a3 = iss).path ?? (_a3.path = []);
    iss.path.unshift(path6);
    return iss;
  });
}
function unwrapMessage(message) {
  return typeof message === "string" ? message : message?.message;
}
function finalizeIssue(iss, ctx, config2) {
  const message = iss.message ? iss.message : unwrapMessage(iss.inst?._zod.def?.error?.(iss)) ?? unwrapMessage(ctx?.error?.(iss)) ?? unwrapMessage(config2.customError?.(iss)) ?? unwrapMessage(config2.localeError?.(iss)) ?? "Invalid input";
  const { inst: _inst, continue: _continue, input: _input, ...rest } = iss;
  rest.path ?? (rest.path = []);
  rest.message = message;
  if (ctx?.reportInput) {
    rest.input = _input;
  }
  return rest;
}
function getSizableOrigin(input) {
  if (input instanceof Set)
    return "set";
  if (input instanceof Map)
    return "map";
  if (input instanceof File)
    return "file";
  return "unknown";
}
function getLengthableOrigin(input) {
  if (Array.isArray(input))
    return "array";
  if (typeof input === "string")
    return "string";
  return "unknown";
}
function parsedType(data) {
  const t = typeof data;
  switch (t) {
    case "number": {
      return Number.isNaN(data) ? "nan" : "number";
    }
    case "object": {
      if (data === null) {
        return "null";
      }
      if (Array.isArray(data)) {
        return "array";
      }
      const obj = data;
      if (obj && Object.getPrototypeOf(obj) !== Object.prototype && "constructor" in obj && obj.constructor) {
        return obj.constructor.name;
      }
    }
  }
  return t;
}
function issue(...args) {
  const [iss, input, inst] = args;
  if (typeof iss === "string") {
    return {
      message: iss,
      code: "custom",
      input,
      inst
    };
  }
  return { ...iss };
}
function cleanEnum(obj) {
  return Object.entries(obj).filter(([k, _]) => {
    return Number.isNaN(Number.parseInt(k, 10));
  }).map((el) => el[1]);
}
function base64ToUint8Array(base642) {
  const binaryString = atob(base642);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}
function uint8ArrayToBase64(bytes) {
  let binaryString = "";
  for (let i = 0; i < bytes.length; i++) {
    binaryString += String.fromCharCode(bytes[i]);
  }
  return btoa(binaryString);
}
function base64urlToUint8Array(base64url2) {
  const base642 = base64url2.replace(/-/g, "+").replace(/_/g, "/");
  const padding = "=".repeat((4 - base642.length % 4) % 4);
  return base64ToUint8Array(base642 + padding);
}
function uint8ArrayToBase64url(bytes) {
  return uint8ArrayToBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}
function hexToUint8Array(hex) {
  const cleanHex = hex.replace(/^0x/, "");
  if (cleanHex.length % 2 !== 0) {
    throw new Error("Invalid hex string length");
  }
  const bytes = new Uint8Array(cleanHex.length / 2);
  for (let i = 0; i < cleanHex.length; i += 2) {
    bytes[i / 2] = Number.parseInt(cleanHex.slice(i, i + 2), 16);
  }
  return bytes;
}
function uint8ArrayToHex(bytes) {
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}
var Class = class {
  constructor(..._args) {
  }
};

// mcp/node_modules/zod/v4/core/errors.js
var initializer = (inst, def) => {
  inst.name = "$ZodError";
  Object.defineProperty(inst, "_zod", {
    value: inst._zod,
    enumerable: false
  });
  Object.defineProperty(inst, "issues", {
    value: def,
    enumerable: false
  });
  inst.message = JSON.stringify(def, jsonStringifyReplacer, 2);
  Object.defineProperty(inst, "toString", {
    value: () => inst.message,
    enumerable: false
  });
};
var $ZodError = $constructor("$ZodError", initializer);
var $ZodRealError = $constructor("$ZodError", initializer, { Parent: Error });
function flattenError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = {};
  const formErrors = [];
  for (const sub of error2.issues) {
    if (sub.path.length > 0) {
      fieldErrors[sub.path[0]] = fieldErrors[sub.path[0]] || [];
      fieldErrors[sub.path[0]].push(mapper(sub));
    } else {
      formErrors.push(mapper(sub));
    }
  }
  return { formErrors, fieldErrors };
}
function formatError(error2, mapper = (issue2) => issue2.message) {
  const fieldErrors = { _errors: [] };
  const processError = (error3, path6 = []) => {
    for (const issue2 of error3.issues) {
      if (issue2.code === "invalid_union" && issue2.errors.length) {
        issue2.errors.map((issues) => processError({ issues }, [...path6, ...issue2.path]));
      } else if (issue2.code === "invalid_key") {
        processError({ issues: issue2.issues }, [...path6, ...issue2.path]);
      } else if (issue2.code === "invalid_element") {
        processError({ issues: issue2.issues }, [...path6, ...issue2.path]);
      } else {
        const fullpath = [...path6, ...issue2.path];
        if (fullpath.length === 0) {
          fieldErrors._errors.push(mapper(issue2));
        } else {
          let curr = fieldErrors;
          let i = 0;
          while (i < fullpath.length) {
            const el = fullpath[i];
            const terminal = i === fullpath.length - 1;
            if (!terminal) {
              curr[el] = curr[el] || { _errors: [] };
            } else {
              curr[el] = curr[el] || { _errors: [] };
              curr[el]._errors.push(mapper(issue2));
            }
            curr = curr[el];
            i++;
          }
        }
      }
    }
  };
  processError(error2);
  return fieldErrors;
}

// mcp/node_modules/zod/v4/core/parse.js
var _parse = (_Err) => (schema, value, _ctx, _params) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError();
  }
  if (result.issues.length) {
    const e = new (_params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
    captureStackTrace(e, _params?.callee);
    throw e;
  }
  return result.value;
};
var _parseAsync = (_Err) => async (schema, value, _ctx, params) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  if (result.issues.length) {
    const e = new (params?.Err ?? _Err)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())));
    captureStackTrace(e, params?.callee);
    throw e;
  }
  return result.value;
};
var _safeParse = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: false } : { async: false };
  const result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise) {
    throw new $ZodAsyncError();
  }
  return result.issues.length ? {
    success: false,
    error: new (_Err ?? $ZodError)(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  } : { success: true, data: result.value };
};
var safeParse = /* @__PURE__ */ _safeParse($ZodRealError);
var _safeParseAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, async: true } : { async: true };
  let result = schema._zod.run({ value, issues: [] }, ctx);
  if (result instanceof Promise)
    result = await result;
  return result.issues.length ? {
    success: false,
    error: new _Err(result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  } : { success: true, data: result.value };
};
var safeParseAsync = /* @__PURE__ */ _safeParseAsync($ZodRealError);
var _encode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _parse(_Err)(schema, value, ctx);
};
var _decode = (_Err) => (schema, value, _ctx) => {
  return _parse(_Err)(schema, value, _ctx);
};
var _encodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _parseAsync(_Err)(schema, value, ctx);
};
var _decodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _parseAsync(_Err)(schema, value, _ctx);
};
var _safeEncode = (_Err) => (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParse(_Err)(schema, value, ctx);
};
var _safeDecode = (_Err) => (schema, value, _ctx) => {
  return _safeParse(_Err)(schema, value, _ctx);
};
var _safeEncodeAsync = (_Err) => async (schema, value, _ctx) => {
  const ctx = _ctx ? { ..._ctx, direction: "backward" } : { direction: "backward" };
  return _safeParseAsync(_Err)(schema, value, ctx);
};
var _safeDecodeAsync = (_Err) => async (schema, value, _ctx) => {
  return _safeParseAsync(_Err)(schema, value, _ctx);
};

// mcp/node_modules/zod/v4/core/regexes.js
var cuid = /^[cC][0-9a-z]{6,}$/;
var cuid2 = /^[0-9a-z]+$/;
var ulid = /^[0-9A-HJKMNP-TV-Za-hjkmnp-tv-z]{26}$/;
var xid = /^[0-9a-vA-V]{20}$/;
var ksuid = /^[A-Za-z0-9]{27}$/;
var nanoid = /^[a-zA-Z0-9_-]{21}$/;
var duration = /^P(?:(\d+W)|(?!.*W)(?=\d|T\d)(\d+Y)?(\d+M)?(\d+D)?(T(?=\d)(\d+H)?(\d+M)?(\d+([.,]\d+)?S)?)?)$/;
var guid = /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;
var uuid = (version2) => {
  if (!version2)
    return /^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/;
  return new RegExp(`^([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-${version2}[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12})$`);
};
var email = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-\.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$/;
var _emoji = `^(\\p{Extended_Pictographic}|\\p{Emoji_Component})+$`;
function emoji() {
  return new RegExp(_emoji, "u");
}
var ipv4 = /^(?:(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])$/;
var ipv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,7}:|([0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}|([0-9a-fA-F]{1,4}:){1,5}(:[0-9a-fA-F]{1,4}){1,2}|([0-9a-fA-F]{1,4}:){1,4}(:[0-9a-fA-F]{1,4}){1,3}|([0-9a-fA-F]{1,4}:){1,3}(:[0-9a-fA-F]{1,4}){1,4}|([0-9a-fA-F]{1,4}:){1,2}(:[0-9a-fA-F]{1,4}){1,5}|[0-9a-fA-F]{1,4}:((:[0-9a-fA-F]{1,4}){1,6})|:((:[0-9a-fA-F]{1,4}){1,7}|:))$/;
var cidrv4 = /^((25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9][0-9]|[0-9])\/([0-9]|[1-2][0-9]|3[0-2])$/;
var cidrv6 = /^(([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}|::|([0-9a-fA-F]{1,4})?::([0-9a-fA-F]{1,4}:?){0,6})\/(12[0-8]|1[01][0-9]|[1-9]?[0-9])$/;
var base64 = /^$|^(?:[0-9a-zA-Z+/]{4})*(?:(?:[0-9a-zA-Z+/]{2}==)|(?:[0-9a-zA-Z+/]{3}=))?$/;
var base64url = /^[A-Za-z0-9_-]*$/;
var httpProtocol = /^https?$/;
var e164 = /^\+[1-9]\d{6,14}$/;
var dateSource = `(?:(?:\\d\\d[2468][048]|\\d\\d[13579][26]|\\d\\d0[48]|[02468][048]00|[13579][26]00)-02-29|\\d{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12]\\d|3[01])|(?:0[469]|11)-(?:0[1-9]|[12]\\d|30)|(?:02)-(?:0[1-9]|1\\d|2[0-8])))`;
var date = /* @__PURE__ */ new RegExp(`^${dateSource}$`);
function timeSource(args) {
  const hhmm = `(?:[01]\\d|2[0-3]):[0-5]\\d`;
  const regex = typeof args.precision === "number" ? args.precision === -1 ? `${hhmm}` : args.precision === 0 ? `${hhmm}:[0-5]\\d` : `${hhmm}:[0-5]\\d\\.\\d{${args.precision}}` : `${hhmm}(?::[0-5]\\d(?:\\.\\d+)?)?`;
  return regex;
}
function time(args) {
  return new RegExp(`^${timeSource(args)}$`);
}
function datetime(args) {
  const time3 = timeSource({ precision: args.precision });
  const opts = ["Z"];
  if (args.local)
    opts.push("");
  if (args.offset)
    opts.push(`([+-](?:[01]\\d|2[0-3]):[0-5]\\d)`);
  const timeRegex = `${time3}(?:${opts.join("|")})`;
  return new RegExp(`^${dateSource}T(?:${timeRegex})$`);
}
var string = (params) => {
  const regex = params ? `[\\s\\S]{${params?.minimum ?? 0},${params?.maximum ?? ""}}` : `[\\s\\S]*`;
  return new RegExp(`^${regex}$`);
};
var integer = /^-?\d+$/;
var number = /^-?\d+(?:\.\d+)?$/;
var boolean = /^(?:true|false)$/i;
var _null = /^null$/i;
var lowercase = /^[^A-Z]*$/;
var uppercase = /^[^a-z]*$/;

// mcp/node_modules/zod/v4/core/checks.js
var $ZodCheck = /* @__PURE__ */ $constructor("$ZodCheck", (inst, def) => {
  var _a3;
  inst._zod ?? (inst._zod = {});
  inst._zod.def = def;
  (_a3 = inst._zod).onattach ?? (_a3.onattach = []);
});
var numericOriginMap = {
  number: "number",
  bigint: "bigint",
  object: "date"
};
var $ZodCheckLessThan = /* @__PURE__ */ $constructor("$ZodCheckLessThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    const curr = (def.inclusive ? bag.maximum : bag.exclusiveMaximum) ?? Number.POSITIVE_INFINITY;
    if (def.value < curr) {
      if (def.inclusive)
        bag.maximum = def.value;
      else
        bag.exclusiveMaximum = def.value;
    }
  });
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value <= def.value : payload.value < def.value) {
      return;
    }
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckGreaterThan = /* @__PURE__ */ $constructor("$ZodCheckGreaterThan", (inst, def) => {
  $ZodCheck.init(inst, def);
  const origin = numericOriginMap[typeof def.value];
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    const curr = (def.inclusive ? bag.minimum : bag.exclusiveMinimum) ?? Number.NEGATIVE_INFINITY;
    if (def.value > curr) {
      if (def.inclusive)
        bag.minimum = def.value;
      else
        bag.exclusiveMinimum = def.value;
    }
  });
  inst._zod.check = (payload) => {
    if (def.inclusive ? payload.value >= def.value : payload.value > def.value) {
      return;
    }
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: typeof def.value === "object" ? def.value.getTime() : def.value,
      input: payload.value,
      inclusive: def.inclusive,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMultipleOf = /* @__PURE__ */ $constructor("$ZodCheckMultipleOf", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.onattach.push((inst2) => {
    var _a3;
    (_a3 = inst2._zod.bag).multipleOf ?? (_a3.multipleOf = def.value);
  });
  inst._zod.check = (payload) => {
    if (typeof payload.value !== typeof def.value)
      throw new Error("Cannot mix number and bigint in multiple_of check.");
    const isMultiple = typeof payload.value === "bigint" ? payload.value % def.value === BigInt(0) : floatSafeRemainder(payload.value, def.value) === 0;
    if (isMultiple)
      return;
    payload.issues.push({
      origin: typeof payload.value,
      code: "not_multiple_of",
      divisor: def.value,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckNumberFormat = /* @__PURE__ */ $constructor("$ZodCheckNumberFormat", (inst, def) => {
  $ZodCheck.init(inst, def);
  def.format = def.format || "float64";
  const isInt = def.format?.includes("int");
  const origin = isInt ? "int" : "number";
  const [minimum, maximum] = NUMBER_FORMAT_RANGES[def.format];
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.format = def.format;
    bag.minimum = minimum;
    bag.maximum = maximum;
    if (isInt)
      bag.pattern = integer;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    if (isInt) {
      if (!Number.isInteger(input)) {
        payload.issues.push({
          expected: origin,
          format: def.format,
          code: "invalid_type",
          continue: false,
          input,
          inst
        });
        return;
      }
      if (!Number.isSafeInteger(input)) {
        if (input > 0) {
          payload.issues.push({
            input,
            code: "too_big",
            maximum: Number.MAX_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        } else {
          payload.issues.push({
            input,
            code: "too_small",
            minimum: Number.MIN_SAFE_INTEGER,
            note: "Integers must be within the safe integer range.",
            inst,
            origin,
            inclusive: true,
            continue: !def.abort
          });
        }
        return;
      }
    }
    if (input < minimum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_small",
        minimum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
    if (input > maximum) {
      payload.issues.push({
        origin: "number",
        input,
        code: "too_big",
        maximum,
        inclusive: true,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCheckMaxLength = /* @__PURE__ */ $constructor("$ZodCheckMaxLength", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== void 0;
  });
  inst._zod.onattach.push((inst2) => {
    const curr = inst2._zod.bag.maximum ?? Number.POSITIVE_INFINITY;
    if (def.maximum < curr)
      inst2._zod.bag.maximum = def.maximum;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const length = input.length;
    if (length <= def.maximum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_big",
      maximum: def.maximum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckMinLength = /* @__PURE__ */ $constructor("$ZodCheckMinLength", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== void 0;
  });
  inst._zod.onattach.push((inst2) => {
    const curr = inst2._zod.bag.minimum ?? Number.NEGATIVE_INFINITY;
    if (def.minimum > curr)
      inst2._zod.bag.minimum = def.minimum;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const length = input.length;
    if (length >= def.minimum)
      return;
    const origin = getLengthableOrigin(input);
    payload.issues.push({
      origin,
      code: "too_small",
      minimum: def.minimum,
      inclusive: true,
      input,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLengthEquals = /* @__PURE__ */ $constructor("$ZodCheckLengthEquals", (inst, def) => {
  var _a3;
  $ZodCheck.init(inst, def);
  (_a3 = inst._zod.def).when ?? (_a3.when = (payload) => {
    const val = payload.value;
    return !nullish(val) && val.length !== void 0;
  });
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.minimum = def.length;
    bag.maximum = def.length;
    bag.length = def.length;
  });
  inst._zod.check = (payload) => {
    const input = payload.value;
    const length = input.length;
    if (length === def.length)
      return;
    const origin = getLengthableOrigin(input);
    const tooBig = length > def.length;
    payload.issues.push({
      origin,
      ...tooBig ? { code: "too_big", maximum: def.length } : { code: "too_small", minimum: def.length },
      inclusive: true,
      exact: true,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStringFormat = /* @__PURE__ */ $constructor("$ZodCheckStringFormat", (inst, def) => {
  var _a3, _b;
  $ZodCheck.init(inst, def);
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.format = def.format;
    if (def.pattern) {
      bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
      bag.patterns.add(def.pattern);
    }
  });
  if (def.pattern)
    (_a3 = inst._zod).check ?? (_a3.check = (payload) => {
      def.pattern.lastIndex = 0;
      if (def.pattern.test(payload.value))
        return;
      payload.issues.push({
        origin: "string",
        code: "invalid_format",
        format: def.format,
        input: payload.value,
        ...def.pattern ? { pattern: def.pattern.toString() } : {},
        inst,
        continue: !def.abort
      });
    });
  else
    (_b = inst._zod).check ?? (_b.check = () => {
    });
});
var $ZodCheckRegex = /* @__PURE__ */ $constructor("$ZodCheckRegex", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    def.pattern.lastIndex = 0;
    if (def.pattern.test(payload.value))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "regex",
      input: payload.value,
      pattern: def.pattern.toString(),
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckLowerCase = /* @__PURE__ */ $constructor("$ZodCheckLowerCase", (inst, def) => {
  def.pattern ?? (def.pattern = lowercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckUpperCase = /* @__PURE__ */ $constructor("$ZodCheckUpperCase", (inst, def) => {
  def.pattern ?? (def.pattern = uppercase);
  $ZodCheckStringFormat.init(inst, def);
});
var $ZodCheckIncludes = /* @__PURE__ */ $constructor("$ZodCheckIncludes", (inst, def) => {
  $ZodCheck.init(inst, def);
  const escapedRegex = escapeRegex(def.includes);
  const pattern = new RegExp(typeof def.position === "number" ? `^.{${def.position}}${escapedRegex}` : escapedRegex);
  def.pattern = pattern;
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.includes(def.includes, def.position))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "includes",
      includes: def.includes,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckStartsWith = /* @__PURE__ */ $constructor("$ZodCheckStartsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`^${escapeRegex(def.prefix)}.*`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.startsWith(def.prefix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "starts_with",
      prefix: def.prefix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckEndsWith = /* @__PURE__ */ $constructor("$ZodCheckEndsWith", (inst, def) => {
  $ZodCheck.init(inst, def);
  const pattern = new RegExp(`.*${escapeRegex(def.suffix)}$`);
  def.pattern ?? (def.pattern = pattern);
  inst._zod.onattach.push((inst2) => {
    const bag = inst2._zod.bag;
    bag.patterns ?? (bag.patterns = /* @__PURE__ */ new Set());
    bag.patterns.add(pattern);
  });
  inst._zod.check = (payload) => {
    if (payload.value.endsWith(def.suffix))
      return;
    payload.issues.push({
      origin: "string",
      code: "invalid_format",
      format: "ends_with",
      suffix: def.suffix,
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodCheckOverwrite = /* @__PURE__ */ $constructor("$ZodCheckOverwrite", (inst, def) => {
  $ZodCheck.init(inst, def);
  inst._zod.check = (payload) => {
    payload.value = def.tx(payload.value);
  };
});

// mcp/node_modules/zod/v4/core/doc.js
var Doc = class {
  constructor(args = []) {
    this.content = [];
    this.indent = 0;
    if (this)
      this.args = args;
  }
  indented(fn) {
    this.indent += 1;
    fn(this);
    this.indent -= 1;
  }
  write(arg) {
    if (typeof arg === "function") {
      arg(this, { execution: "sync" });
      arg(this, { execution: "async" });
      return;
    }
    const content = arg;
    const lines = content.split("\n").filter((x) => x);
    const minIndent = Math.min(...lines.map((x) => x.length - x.trimStart().length));
    const dedented = lines.map((x) => x.slice(minIndent)).map((x) => " ".repeat(this.indent * 2) + x);
    for (const line of dedented) {
      this.content.push(line);
    }
  }
  compile() {
    const F = Function;
    const args = this?.args;
    const content = this?.content ?? [``];
    const lines = [...content.map((x) => `  ${x}`)];
    return new F(...args, lines.join("\n"));
  }
};

// mcp/node_modules/zod/v4/core/versions.js
var version = {
  major: 4,
  minor: 4,
  patch: 3
};

// mcp/node_modules/zod/v4/core/schemas.js
var $ZodType = /* @__PURE__ */ $constructor("$ZodType", (inst, def) => {
  var _a3;
  inst ?? (inst = {});
  inst._zod.def = def;
  inst._zod.bag = inst._zod.bag || {};
  inst._zod.version = version;
  const checks = [...inst._zod.def.checks ?? []];
  if (inst._zod.traits.has("$ZodCheck")) {
    checks.unshift(inst);
  }
  for (const ch of checks) {
    for (const fn of ch._zod.onattach) {
      fn(inst);
    }
  }
  if (checks.length === 0) {
    (_a3 = inst._zod).deferred ?? (_a3.deferred = []);
    inst._zod.deferred?.push(() => {
      inst._zod.run = inst._zod.parse;
    });
  } else {
    const runChecks = (payload, checks2, ctx) => {
      let isAborted = aborted(payload);
      let asyncResult;
      for (const ch of checks2) {
        if (ch._zod.def.when) {
          if (explicitlyAborted(payload))
            continue;
          const shouldRun = ch._zod.def.when(payload);
          if (!shouldRun)
            continue;
        } else if (isAborted) {
          continue;
        }
        const currLen = payload.issues.length;
        const _ = ch._zod.check(payload);
        if (_ instanceof Promise && ctx?.async === false) {
          throw new $ZodAsyncError();
        }
        if (asyncResult || _ instanceof Promise) {
          asyncResult = (asyncResult ?? Promise.resolve()).then(async () => {
            await _;
            const nextLen = payload.issues.length;
            if (nextLen === currLen)
              return;
            if (!isAborted)
              isAborted = aborted(payload, currLen);
          });
        } else {
          const nextLen = payload.issues.length;
          if (nextLen === currLen)
            continue;
          if (!isAborted)
            isAborted = aborted(payload, currLen);
        }
      }
      if (asyncResult) {
        return asyncResult.then(() => {
          return payload;
        });
      }
      return payload;
    };
    const handleCanaryResult = (canary, payload, ctx) => {
      if (aborted(canary)) {
        canary.aborted = true;
        return canary;
      }
      const checkResult = runChecks(payload, checks, ctx);
      if (checkResult instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return checkResult.then((checkResult2) => inst._zod.parse(checkResult2, ctx));
      }
      return inst._zod.parse(checkResult, ctx);
    };
    inst._zod.run = (payload, ctx) => {
      if (ctx.skipChecks) {
        return inst._zod.parse(payload, ctx);
      }
      if (ctx.direction === "backward") {
        const canary = inst._zod.parse({ value: payload.value, issues: [] }, { ...ctx, skipChecks: true });
        if (canary instanceof Promise) {
          return canary.then((canary2) => {
            return handleCanaryResult(canary2, payload, ctx);
          });
        }
        return handleCanaryResult(canary, payload, ctx);
      }
      const result = inst._zod.parse(payload, ctx);
      if (result instanceof Promise) {
        if (ctx.async === false)
          throw new $ZodAsyncError();
        return result.then((result2) => runChecks(result2, checks, ctx));
      }
      return runChecks(result, checks, ctx);
    };
  }
  defineLazy(inst, "~standard", () => ({
    validate: (value) => {
      try {
        const r = safeParse(inst, value);
        return r.success ? { value: r.data } : { issues: r.error?.issues };
      } catch (_) {
        return safeParseAsync(inst, value).then((r) => r.success ? { value: r.data } : { issues: r.error?.issues });
      }
    },
    vendor: "zod",
    version: 1
  }));
});
var $ZodString = /* @__PURE__ */ $constructor("$ZodString", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = [...inst?._zod.bag?.patterns ?? []].pop() ?? string(inst._zod.bag);
  inst._zod.parse = (payload, _) => {
    if (def.coerce)
      try {
        payload.value = String(payload.value);
      } catch (_2) {
      }
    if (typeof payload.value === "string")
      return payload;
    payload.issues.push({
      expected: "string",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
var $ZodStringFormat = /* @__PURE__ */ $constructor("$ZodStringFormat", (inst, def) => {
  $ZodCheckStringFormat.init(inst, def);
  $ZodString.init(inst, def);
});
var $ZodGUID = /* @__PURE__ */ $constructor("$ZodGUID", (inst, def) => {
  def.pattern ?? (def.pattern = guid);
  $ZodStringFormat.init(inst, def);
});
var $ZodUUID = /* @__PURE__ */ $constructor("$ZodUUID", (inst, def) => {
  if (def.version) {
    const versionMap = {
      v1: 1,
      v2: 2,
      v3: 3,
      v4: 4,
      v5: 5,
      v6: 6,
      v7: 7,
      v8: 8
    };
    const v = versionMap[def.version];
    if (v === void 0)
      throw new Error(`Invalid UUID version: "${def.version}"`);
    def.pattern ?? (def.pattern = uuid(v));
  } else
    def.pattern ?? (def.pattern = uuid());
  $ZodStringFormat.init(inst, def);
});
var $ZodEmail = /* @__PURE__ */ $constructor("$ZodEmail", (inst, def) => {
  def.pattern ?? (def.pattern = email);
  $ZodStringFormat.init(inst, def);
});
var $ZodURL = /* @__PURE__ */ $constructor("$ZodURL", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    try {
      const trimmed = payload.value.trim();
      if (!def.normalize && def.protocol?.source === httpProtocol.source) {
        if (!/^https?:\/\//i.test(trimmed)) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            note: "Invalid URL format",
            input: payload.value,
            inst,
            continue: !def.abort
          });
          return;
        }
      }
      const url3 = new URL(trimmed);
      if (def.hostname) {
        def.hostname.lastIndex = 0;
        if (!def.hostname.test(url3.hostname)) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            note: "Invalid hostname",
            pattern: def.hostname.source,
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      }
      if (def.protocol) {
        def.protocol.lastIndex = 0;
        if (!def.protocol.test(url3.protocol.endsWith(":") ? url3.protocol.slice(0, -1) : url3.protocol)) {
          payload.issues.push({
            code: "invalid_format",
            format: "url",
            note: "Invalid protocol",
            pattern: def.protocol.source,
            input: payload.value,
            inst,
            continue: !def.abort
          });
        }
      }
      if (def.normalize) {
        payload.value = url3.href;
      } else {
        payload.value = trimmed;
      }
      return;
    } catch (_) {
      payload.issues.push({
        code: "invalid_format",
        format: "url",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodEmoji = /* @__PURE__ */ $constructor("$ZodEmoji", (inst, def) => {
  def.pattern ?? (def.pattern = emoji());
  $ZodStringFormat.init(inst, def);
});
var $ZodNanoID = /* @__PURE__ */ $constructor("$ZodNanoID", (inst, def) => {
  def.pattern ?? (def.pattern = nanoid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID = /* @__PURE__ */ $constructor("$ZodCUID", (inst, def) => {
  def.pattern ?? (def.pattern = cuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodCUID2 = /* @__PURE__ */ $constructor("$ZodCUID2", (inst, def) => {
  def.pattern ?? (def.pattern = cuid2);
  $ZodStringFormat.init(inst, def);
});
var $ZodULID = /* @__PURE__ */ $constructor("$ZodULID", (inst, def) => {
  def.pattern ?? (def.pattern = ulid);
  $ZodStringFormat.init(inst, def);
});
var $ZodXID = /* @__PURE__ */ $constructor("$ZodXID", (inst, def) => {
  def.pattern ?? (def.pattern = xid);
  $ZodStringFormat.init(inst, def);
});
var $ZodKSUID = /* @__PURE__ */ $constructor("$ZodKSUID", (inst, def) => {
  def.pattern ?? (def.pattern = ksuid);
  $ZodStringFormat.init(inst, def);
});
var $ZodISODateTime = /* @__PURE__ */ $constructor("$ZodISODateTime", (inst, def) => {
  def.pattern ?? (def.pattern = datetime(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODate = /* @__PURE__ */ $constructor("$ZodISODate", (inst, def) => {
  def.pattern ?? (def.pattern = date);
  $ZodStringFormat.init(inst, def);
});
var $ZodISOTime = /* @__PURE__ */ $constructor("$ZodISOTime", (inst, def) => {
  def.pattern ?? (def.pattern = time(def));
  $ZodStringFormat.init(inst, def);
});
var $ZodISODuration = /* @__PURE__ */ $constructor("$ZodISODuration", (inst, def) => {
  def.pattern ?? (def.pattern = duration);
  $ZodStringFormat.init(inst, def);
});
var $ZodIPv4 = /* @__PURE__ */ $constructor("$ZodIPv4", (inst, def) => {
  def.pattern ?? (def.pattern = ipv4);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.format = `ipv4`;
});
var $ZodIPv6 = /* @__PURE__ */ $constructor("$ZodIPv6", (inst, def) => {
  def.pattern ?? (def.pattern = ipv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.format = `ipv6`;
  inst._zod.check = (payload) => {
    try {
      new URL(`http://[${payload.value}]`);
    } catch {
      payload.issues.push({
        code: "invalid_format",
        format: "ipv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
var $ZodCIDRv4 = /* @__PURE__ */ $constructor("$ZodCIDRv4", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv4);
  $ZodStringFormat.init(inst, def);
});
var $ZodCIDRv6 = /* @__PURE__ */ $constructor("$ZodCIDRv6", (inst, def) => {
  def.pattern ?? (def.pattern = cidrv6);
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    const parts = payload.value.split("/");
    try {
      if (parts.length !== 2)
        throw new Error();
      const [address, prefix] = parts;
      if (!prefix)
        throw new Error();
      const prefixNum = Number(prefix);
      if (`${prefixNum}` !== prefix)
        throw new Error();
      if (prefixNum < 0 || prefixNum > 128)
        throw new Error();
      new URL(`http://[${address}]`);
    } catch {
      payload.issues.push({
        code: "invalid_format",
        format: "cidrv6",
        input: payload.value,
        inst,
        continue: !def.abort
      });
    }
  };
});
function isValidBase64(data) {
  if (data === "")
    return true;
  if (/\s/.test(data))
    return false;
  if (data.length % 4 !== 0)
    return false;
  try {
    atob(data);
    return true;
  } catch {
    return false;
  }
}
var $ZodBase64 = /* @__PURE__ */ $constructor("$ZodBase64", (inst, def) => {
  def.pattern ?? (def.pattern = base64);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.contentEncoding = "base64";
  inst._zod.check = (payload) => {
    if (isValidBase64(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
function isValidBase64URL(data) {
  if (!base64url.test(data))
    return false;
  const base642 = data.replace(/[-_]/g, (c) => c === "-" ? "+" : "/");
  const padded = base642.padEnd(Math.ceil(base642.length / 4) * 4, "=");
  return isValidBase64(padded);
}
var $ZodBase64URL = /* @__PURE__ */ $constructor("$ZodBase64URL", (inst, def) => {
  def.pattern ?? (def.pattern = base64url);
  $ZodStringFormat.init(inst, def);
  inst._zod.bag.contentEncoding = "base64url";
  inst._zod.check = (payload) => {
    if (isValidBase64URL(payload.value))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "base64url",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodE164 = /* @__PURE__ */ $constructor("$ZodE164", (inst, def) => {
  def.pattern ?? (def.pattern = e164);
  $ZodStringFormat.init(inst, def);
});
function isValidJWT(token, algorithm = null) {
  try {
    const tokensParts = token.split(".");
    if (tokensParts.length !== 3)
      return false;
    const [header] = tokensParts;
    if (!header)
      return false;
    const parsedHeader = JSON.parse(atob(header));
    if ("typ" in parsedHeader && parsedHeader?.typ !== "JWT")
      return false;
    if (!parsedHeader.alg)
      return false;
    if (algorithm && (!("alg" in parsedHeader) || parsedHeader.alg !== algorithm))
      return false;
    return true;
  } catch {
    return false;
  }
}
var $ZodJWT = /* @__PURE__ */ $constructor("$ZodJWT", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  inst._zod.check = (payload) => {
    if (isValidJWT(payload.value, def.alg))
      return;
    payload.issues.push({
      code: "invalid_format",
      format: "jwt",
      input: payload.value,
      inst,
      continue: !def.abort
    });
  };
});
var $ZodNumber = /* @__PURE__ */ $constructor("$ZodNumber", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = inst._zod.bag.pattern ?? number;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Number(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "number" && !Number.isNaN(input) && Number.isFinite(input)) {
      return payload;
    }
    const received = typeof input === "number" ? Number.isNaN(input) ? "NaN" : !Number.isFinite(input) ? "Infinity" : void 0 : void 0;
    payload.issues.push({
      expected: "number",
      code: "invalid_type",
      input,
      inst,
      ...received ? { received } : {}
    });
    return payload;
  };
});
var $ZodNumberFormat = /* @__PURE__ */ $constructor("$ZodNumberFormat", (inst, def) => {
  $ZodCheckNumberFormat.init(inst, def);
  $ZodNumber.init(inst, def);
});
var $ZodBoolean = /* @__PURE__ */ $constructor("$ZodBoolean", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = boolean;
  inst._zod.parse = (payload, _ctx) => {
    if (def.coerce)
      try {
        payload.value = Boolean(payload.value);
      } catch (_) {
      }
    const input = payload.value;
    if (typeof input === "boolean")
      return payload;
    payload.issues.push({
      expected: "boolean",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodNull = /* @__PURE__ */ $constructor("$ZodNull", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.pattern = _null;
  inst._zod.values = /* @__PURE__ */ new Set([null]);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (input === null)
      return payload;
    payload.issues.push({
      expected: "null",
      code: "invalid_type",
      input,
      inst
    });
    return payload;
  };
});
var $ZodUnknown = /* @__PURE__ */ $constructor("$ZodUnknown", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload) => payload;
});
var $ZodNever = /* @__PURE__ */ $constructor("$ZodNever", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _ctx) => {
    payload.issues.push({
      expected: "never",
      code: "invalid_type",
      input: payload.value,
      inst
    });
    return payload;
  };
});
function handleArrayResult(result, final, index) {
  if (result.issues.length) {
    final.issues.push(...prefixIssues(index, result.issues));
  }
  final.value[index] = result.value;
}
var $ZodArray = /* @__PURE__ */ $constructor("$ZodArray", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!Array.isArray(input)) {
      payload.issues.push({
        expected: "array",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = Array(input.length);
    const proms = [];
    for (let i = 0; i < input.length; i++) {
      const item = input[i];
      const result = def.element._zod.run({
        value: item,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        proms.push(result.then((result2) => handleArrayResult(result2, payload, i)));
      } else {
        handleArrayResult(result, payload, i);
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
function handlePropertyResult(result, final, key, input, isOptionalIn, isOptionalOut) {
  const isPresent = key in input;
  if (result.issues.length) {
    if (isOptionalIn && isOptionalOut && !isPresent) {
      return;
    }
    final.issues.push(...prefixIssues(key, result.issues));
  }
  if (!isPresent && !isOptionalIn) {
    if (!result.issues.length) {
      final.issues.push({
        code: "invalid_type",
        expected: "nonoptional",
        input: void 0,
        path: [key]
      });
    }
    return;
  }
  if (result.value === void 0) {
    if (isPresent) {
      final.value[key] = void 0;
    }
  } else {
    final.value[key] = result.value;
  }
}
function normalizeDef(def) {
  const keys = Object.keys(def.shape);
  for (const k of keys) {
    if (!def.shape?.[k]?._zod?.traits?.has("$ZodType")) {
      throw new Error(`Invalid element at key "${k}": expected a Zod schema`);
    }
  }
  const okeys = optionalKeys(def.shape);
  return {
    ...def,
    keys,
    keySet: new Set(keys),
    numKeys: keys.length,
    optionalKeys: new Set(okeys)
  };
}
function handleCatchall(proms, input, payload, ctx, def, inst) {
  const unrecognized = [];
  const keySet = def.keySet;
  const _catchall = def.catchall._zod;
  const t = _catchall.def.type;
  const isOptionalIn = _catchall.optin === "optional";
  const isOptionalOut = _catchall.optout === "optional";
  for (const key in input) {
    if (key === "__proto__")
      continue;
    if (keySet.has(key))
      continue;
    if (t === "never") {
      unrecognized.push(key);
      continue;
    }
    const r = _catchall.run({ value: input[key], issues: [] }, ctx);
    if (r instanceof Promise) {
      proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, isOptionalIn, isOptionalOut)));
    } else {
      handlePropertyResult(r, payload, key, input, isOptionalIn, isOptionalOut);
    }
  }
  if (unrecognized.length) {
    payload.issues.push({
      code: "unrecognized_keys",
      keys: unrecognized,
      input,
      inst
    });
  }
  if (!proms.length)
    return payload;
  return Promise.all(proms).then(() => {
    return payload;
  });
}
var $ZodObject = /* @__PURE__ */ $constructor("$ZodObject", (inst, def) => {
  $ZodType.init(inst, def);
  const desc = Object.getOwnPropertyDescriptor(def, "shape");
  if (!desc?.get) {
    const sh = def.shape;
    Object.defineProperty(def, "shape", {
      get: () => {
        const newSh = { ...sh };
        Object.defineProperty(def, "shape", {
          value: newSh
        });
        return newSh;
      }
    });
  }
  const _normalized = cached(() => normalizeDef(def));
  defineLazy(inst._zod, "propValues", () => {
    const shape = def.shape;
    const propValues = {};
    for (const key in shape) {
      const field = shape[key]._zod;
      if (field.values) {
        propValues[key] ?? (propValues[key] = /* @__PURE__ */ new Set());
        for (const v of field.values)
          propValues[key].add(v);
      }
    }
    return propValues;
  });
  const isObject2 = isObject;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    payload.value = {};
    const proms = [];
    const shape = value.shape;
    for (const key of value.keys) {
      const el = shape[key];
      const isOptionalIn = el._zod.optin === "optional";
      const isOptionalOut = el._zod.optout === "optional";
      const r = el._zod.run({ value: input[key], issues: [] }, ctx);
      if (r instanceof Promise) {
        proms.push(r.then((r2) => handlePropertyResult(r2, payload, key, input, isOptionalIn, isOptionalOut)));
      } else {
        handlePropertyResult(r, payload, key, input, isOptionalIn, isOptionalOut);
      }
    }
    if (!catchall) {
      return proms.length ? Promise.all(proms).then(() => payload) : payload;
    }
    return handleCatchall(proms, input, payload, ctx, _normalized.value, inst);
  };
});
var $ZodObjectJIT = /* @__PURE__ */ $constructor("$ZodObjectJIT", (inst, def) => {
  $ZodObject.init(inst, def);
  const superParse = inst._zod.parse;
  const _normalized = cached(() => normalizeDef(def));
  const generateFastpass = (shape) => {
    const doc = new Doc(["shape", "payload", "ctx"]);
    const normalized = _normalized.value;
    const parseStr = (key) => {
      const k = esc(key);
      return `shape[${k}]._zod.run({ value: input[${k}], issues: [] }, ctx)`;
    };
    doc.write(`const input = payload.value;`);
    const ids = /* @__PURE__ */ Object.create(null);
    let counter = 0;
    for (const key of normalized.keys) {
      ids[key] = `key_${counter++}`;
    }
    doc.write(`const newResult = {};`);
    for (const key of normalized.keys) {
      const id = ids[key];
      const k = esc(key);
      const schema = shape[key];
      const isOptionalIn = schema?._zod?.optin === "optional";
      const isOptionalOut = schema?._zod?.optout === "optional";
      doc.write(`const ${id} = ${parseStr(key)};`);
      if (isOptionalIn && isOptionalOut) {
        doc.write(`
        if (${id}.issues.length) {
          if (${k} in input) {
            payload.issues = payload.issues.concat(${id}.issues.map(iss => ({
              ...iss,
              path: iss.path ? [${k}, ...iss.path] : [${k}]
            })));
          }
        }
        
        if (${id}.value === undefined) {
          if (${k} in input) {
            newResult[${k}] = undefined;
          }
        } else {
          newResult[${k}] = ${id}.value;
        }
        
      `);
      } else if (!isOptionalIn) {
        doc.write(`
        const ${id}_present = ${k} in input;
        if (${id}.issues.length) {
          payload.issues = payload.issues.concat(${id}.issues.map(iss => ({
            ...iss,
            path: iss.path ? [${k}, ...iss.path] : [${k}]
          })));
        }
        if (!${id}_present && !${id}.issues.length) {
          payload.issues.push({
            code: "invalid_type",
            expected: "nonoptional",
            input: undefined,
            path: [${k}]
          });
        }

        if (${id}_present) {
          if (${id}.value === undefined) {
            newResult[${k}] = undefined;
          } else {
            newResult[${k}] = ${id}.value;
          }
        }

      `);
      } else {
        doc.write(`
        if (${id}.issues.length) {
          payload.issues = payload.issues.concat(${id}.issues.map(iss => ({
            ...iss,
            path: iss.path ? [${k}, ...iss.path] : [${k}]
          })));
        }
        
        if (${id}.value === undefined) {
          if (${k} in input) {
            newResult[${k}] = undefined;
          }
        } else {
          newResult[${k}] = ${id}.value;
        }
        
      `);
      }
    }
    doc.write(`payload.value = newResult;`);
    doc.write(`return payload;`);
    const fn = doc.compile();
    return (payload, ctx) => fn(shape, payload, ctx);
  };
  let fastpass;
  const isObject2 = isObject;
  const jit = !globalConfig.jitless;
  const allowsEval2 = allowsEval;
  const fastEnabled = jit && allowsEval2.value;
  const catchall = def.catchall;
  let value;
  inst._zod.parse = (payload, ctx) => {
    value ?? (value = _normalized.value);
    const input = payload.value;
    if (!isObject2(input)) {
      payload.issues.push({
        expected: "object",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    if (jit && fastEnabled && ctx?.async === false && ctx.jitless !== true) {
      if (!fastpass)
        fastpass = generateFastpass(def.shape);
      payload = fastpass(payload, ctx);
      if (!catchall)
        return payload;
      return handleCatchall([], input, payload, ctx, value, inst);
    }
    return superParse(payload, ctx);
  };
});
function handleUnionResults(results, final, inst, ctx) {
  for (const result of results) {
    if (result.issues.length === 0) {
      final.value = result.value;
      return final;
    }
  }
  const nonaborted = results.filter((r) => !aborted(r));
  if (nonaborted.length === 1) {
    final.value = nonaborted[0].value;
    return nonaborted[0];
  }
  final.issues.push({
    code: "invalid_union",
    input: final.value,
    inst,
    errors: results.map((result) => result.issues.map((iss) => finalizeIssue(iss, ctx, config())))
  });
  return final;
}
var $ZodUnion = /* @__PURE__ */ $constructor("$ZodUnion", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "optin", () => def.options.some((o) => o._zod.optin === "optional") ? "optional" : void 0);
  defineLazy(inst._zod, "optout", () => def.options.some((o) => o._zod.optout === "optional") ? "optional" : void 0);
  defineLazy(inst._zod, "values", () => {
    if (def.options.every((o) => o._zod.values)) {
      return new Set(def.options.flatMap((option) => Array.from(option._zod.values)));
    }
    return void 0;
  });
  defineLazy(inst._zod, "pattern", () => {
    if (def.options.every((o) => o._zod.pattern)) {
      const patterns = def.options.map((o) => o._zod.pattern);
      return new RegExp(`^(${patterns.map((p) => cleanRegex(p.source)).join("|")})$`);
    }
    return void 0;
  });
  const first = def.options.length === 1 ? def.options[0]._zod.run : null;
  inst._zod.parse = (payload, ctx) => {
    if (first) {
      return first(payload, ctx);
    }
    let async = false;
    const results = [];
    for (const option of def.options) {
      const result = option._zod.run({
        value: payload.value,
        issues: []
      }, ctx);
      if (result instanceof Promise) {
        results.push(result);
        async = true;
      } else {
        if (result.issues.length === 0)
          return result;
        results.push(result);
      }
    }
    if (!async)
      return handleUnionResults(results, payload, inst, ctx);
    return Promise.all(results).then((results2) => {
      return handleUnionResults(results2, payload, inst, ctx);
    });
  };
});
var $ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("$ZodDiscriminatedUnion", (inst, def) => {
  def.inclusive = false;
  $ZodUnion.init(inst, def);
  const _super = inst._zod.parse;
  defineLazy(inst._zod, "propValues", () => {
    const propValues = {};
    for (const option of def.options) {
      const pv = option._zod.propValues;
      if (!pv || Object.keys(pv).length === 0)
        throw new Error(`Invalid discriminated union option at index "${def.options.indexOf(option)}"`);
      for (const [k, v] of Object.entries(pv)) {
        if (!propValues[k])
          propValues[k] = /* @__PURE__ */ new Set();
        for (const val of v) {
          propValues[k].add(val);
        }
      }
    }
    return propValues;
  });
  const disc = cached(() => {
    const opts = def.options;
    const map = /* @__PURE__ */ new Map();
    for (const o of opts) {
      const values = o._zod.propValues?.[def.discriminator];
      if (!values || values.size === 0)
        throw new Error(`Invalid discriminated union option at index "${def.options.indexOf(o)}"`);
      for (const v of values) {
        if (map.has(v)) {
          throw new Error(`Duplicate discriminator value "${String(v)}"`);
        }
        map.set(v, o);
      }
    }
    return map;
  });
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isObject(input)) {
      payload.issues.push({
        code: "invalid_type",
        expected: "object",
        input,
        inst
      });
      return payload;
    }
    const opt = disc.value.get(input?.[def.discriminator]);
    if (opt) {
      return opt._zod.run(payload, ctx);
    }
    if (def.unionFallback || ctx.direction === "backward") {
      return _super(payload, ctx);
    }
    payload.issues.push({
      code: "invalid_union",
      errors: [],
      note: "No matching discriminator",
      discriminator: def.discriminator,
      options: Array.from(disc.value.keys()),
      input,
      path: [def.discriminator],
      inst
    });
    return payload;
  };
});
var $ZodIntersection = /* @__PURE__ */ $constructor("$ZodIntersection", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    const left = def.left._zod.run({ value: input, issues: [] }, ctx);
    const right = def.right._zod.run({ value: input, issues: [] }, ctx);
    const async = left instanceof Promise || right instanceof Promise;
    if (async) {
      return Promise.all([left, right]).then(([left2, right2]) => {
        return handleIntersectionResults(payload, left2, right2);
      });
    }
    return handleIntersectionResults(payload, left, right);
  };
});
function mergeValues(a, b) {
  if (a === b) {
    return { valid: true, data: a };
  }
  if (a instanceof Date && b instanceof Date && +a === +b) {
    return { valid: true, data: a };
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const bKeys = Object.keys(b);
    const sharedKeys = Object.keys(a).filter((key) => bKeys.indexOf(key) !== -1);
    const newObj = { ...a, ...b };
    for (const key of sharedKeys) {
      const sharedValue = mergeValues(a[key], b[key]);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [key, ...sharedValue.mergeErrorPath]
        };
      }
      newObj[key] = sharedValue.data;
    }
    return { valid: true, data: newObj };
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      return { valid: false, mergeErrorPath: [] };
    }
    const newArray = [];
    for (let index = 0; index < a.length; index++) {
      const itemA = a[index];
      const itemB = b[index];
      const sharedValue = mergeValues(itemA, itemB);
      if (!sharedValue.valid) {
        return {
          valid: false,
          mergeErrorPath: [index, ...sharedValue.mergeErrorPath]
        };
      }
      newArray.push(sharedValue.data);
    }
    return { valid: true, data: newArray };
  }
  return { valid: false, mergeErrorPath: [] };
}
function handleIntersectionResults(result, left, right) {
  const unrecKeys = /* @__PURE__ */ new Map();
  let unrecIssue;
  for (const iss of left.issues) {
    if (iss.code === "unrecognized_keys") {
      unrecIssue ?? (unrecIssue = iss);
      for (const k of iss.keys) {
        if (!unrecKeys.has(k))
          unrecKeys.set(k, {});
        unrecKeys.get(k).l = true;
      }
    } else {
      result.issues.push(iss);
    }
  }
  for (const iss of right.issues) {
    if (iss.code === "unrecognized_keys") {
      for (const k of iss.keys) {
        if (!unrecKeys.has(k))
          unrecKeys.set(k, {});
        unrecKeys.get(k).r = true;
      }
    } else {
      result.issues.push(iss);
    }
  }
  const bothKeys = [...unrecKeys].filter(([, f]) => f.l && f.r).map(([k]) => k);
  if (bothKeys.length && unrecIssue) {
    result.issues.push({ ...unrecIssue, keys: bothKeys });
  }
  if (aborted(result))
    return result;
  const merged = mergeValues(left.value, right.value);
  if (!merged.valid) {
    throw new Error(`Unmergable intersection. Error path: ${JSON.stringify(merged.mergeErrorPath)}`);
  }
  result.value = merged.data;
  return result;
}
var $ZodRecord = /* @__PURE__ */ $constructor("$ZodRecord", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, ctx) => {
    const input = payload.value;
    if (!isPlainObject(input)) {
      payload.issues.push({
        expected: "record",
        code: "invalid_type",
        input,
        inst
      });
      return payload;
    }
    const proms = [];
    const values = def.keyType._zod.values;
    if (values) {
      payload.value = {};
      const recordKeys = /* @__PURE__ */ new Set();
      for (const key of values) {
        if (typeof key === "string" || typeof key === "number" || typeof key === "symbol") {
          recordKeys.add(typeof key === "number" ? key.toString() : key);
          const keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
          if (keyResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (keyResult.issues.length) {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
            continue;
          }
          const outKey = keyResult.value;
          const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
          if (result instanceof Promise) {
            proms.push(result.then((result2) => {
              if (result2.issues.length) {
                payload.issues.push(...prefixIssues(key, result2.issues));
              }
              payload.value[outKey] = result2.value;
            }));
          } else {
            if (result.issues.length) {
              payload.issues.push(...prefixIssues(key, result.issues));
            }
            payload.value[outKey] = result.value;
          }
        }
      }
      let unrecognized;
      for (const key in input) {
        if (!recordKeys.has(key)) {
          unrecognized = unrecognized ?? [];
          unrecognized.push(key);
        }
      }
      if (unrecognized && unrecognized.length > 0) {
        payload.issues.push({
          code: "unrecognized_keys",
          input,
          inst,
          keys: unrecognized
        });
      }
    } else {
      payload.value = {};
      for (const key of Reflect.ownKeys(input)) {
        if (key === "__proto__")
          continue;
        if (!Object.prototype.propertyIsEnumerable.call(input, key))
          continue;
        let keyResult = def.keyType._zod.run({ value: key, issues: [] }, ctx);
        if (keyResult instanceof Promise) {
          throw new Error("Async schemas not supported in object keys currently");
        }
        const checkNumericKey = typeof key === "string" && number.test(key) && keyResult.issues.length;
        if (checkNumericKey) {
          const retryResult = def.keyType._zod.run({ value: Number(key), issues: [] }, ctx);
          if (retryResult instanceof Promise) {
            throw new Error("Async schemas not supported in object keys currently");
          }
          if (retryResult.issues.length === 0) {
            keyResult = retryResult;
          }
        }
        if (keyResult.issues.length) {
          if (def.mode === "loose") {
            payload.value[key] = input[key];
          } else {
            payload.issues.push({
              code: "invalid_key",
              origin: "record",
              issues: keyResult.issues.map((iss) => finalizeIssue(iss, ctx, config())),
              input: key,
              path: [key],
              inst
            });
          }
          continue;
        }
        const result = def.valueType._zod.run({ value: input[key], issues: [] }, ctx);
        if (result instanceof Promise) {
          proms.push(result.then((result2) => {
            if (result2.issues.length) {
              payload.issues.push(...prefixIssues(key, result2.issues));
            }
            payload.value[keyResult.value] = result2.value;
          }));
        } else {
          if (result.issues.length) {
            payload.issues.push(...prefixIssues(key, result.issues));
          }
          payload.value[keyResult.value] = result.value;
        }
      }
    }
    if (proms.length) {
      return Promise.all(proms).then(() => payload);
    }
    return payload;
  };
});
var $ZodEnum = /* @__PURE__ */ $constructor("$ZodEnum", (inst, def) => {
  $ZodType.init(inst, def);
  const values = getEnumValues(def.entries);
  const valuesSet = new Set(values);
  inst._zod.values = valuesSet;
  inst._zod.pattern = new RegExp(`^(${values.filter((k) => propertyKeyTypes.has(typeof k)).map((o) => typeof o === "string" ? escapeRegex(o) : o.toString()).join("|")})$`);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (valuesSet.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodLiteral = /* @__PURE__ */ $constructor("$ZodLiteral", (inst, def) => {
  $ZodType.init(inst, def);
  if (def.values.length === 0) {
    throw new Error("Cannot create literal schema with no valid values");
  }
  const values = new Set(def.values);
  inst._zod.values = values;
  inst._zod.pattern = new RegExp(`^(${def.values.map((o) => typeof o === "string" ? escapeRegex(o) : o ? escapeRegex(o.toString()) : String(o)).join("|")})$`);
  inst._zod.parse = (payload, _ctx) => {
    const input = payload.value;
    if (values.has(input)) {
      return payload;
    }
    payload.issues.push({
      code: "invalid_value",
      values: def.values,
      input,
      inst
    });
    return payload;
  };
});
var $ZodTransform = /* @__PURE__ */ $constructor("$ZodTransform", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    const _out = def.transform(payload.value, payload);
    if (ctx.async) {
      const output = _out instanceof Promise ? _out : Promise.resolve(_out);
      return output.then((output2) => {
        payload.value = output2;
        payload.fallback = true;
        return payload;
      });
    }
    if (_out instanceof Promise) {
      throw new $ZodAsyncError();
    }
    payload.value = _out;
    payload.fallback = true;
    return payload;
  };
});
function handleOptionalResult(result, input) {
  if (input === void 0 && (result.issues.length || result.fallback)) {
    return { issues: [], value: void 0 };
  }
  return result;
}
var $ZodOptional = /* @__PURE__ */ $constructor("$ZodOptional", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  inst._zod.optout = "optional";
  defineLazy(inst._zod, "values", () => {
    return def.innerType._zod.values ? /* @__PURE__ */ new Set([...def.innerType._zod.values, void 0]) : void 0;
  });
  defineLazy(inst._zod, "pattern", () => {
    const pattern = def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)})?$`) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (def.innerType._zod.optin === "optional") {
      const input = payload.value;
      const result = def.innerType._zod.run(payload, ctx);
      if (result instanceof Promise)
        return result.then((r) => handleOptionalResult(r, input));
      return handleOptionalResult(result, input);
    }
    if (payload.value === void 0) {
      return payload;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodExactOptional = /* @__PURE__ */ $constructor("$ZodExactOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  defineLazy(inst._zod, "pattern", () => def.innerType._zod.pattern);
  inst._zod.parse = (payload, ctx) => {
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNullable = /* @__PURE__ */ $constructor("$ZodNullable", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "optin", () => def.innerType._zod.optin);
  defineLazy(inst._zod, "optout", () => def.innerType._zod.optout);
  defineLazy(inst._zod, "pattern", () => {
    const pattern = def.innerType._zod.pattern;
    return pattern ? new RegExp(`^(${cleanRegex(pattern.source)}|null)$`) : void 0;
  });
  defineLazy(inst._zod, "values", () => {
    return def.innerType._zod.values ? /* @__PURE__ */ new Set([...def.innerType._zod.values, null]) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    if (payload.value === null)
      return payload;
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodDefault = /* @__PURE__ */ $constructor("$ZodDefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
      return payload;
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleDefaultResult(result2, def));
    }
    return handleDefaultResult(result, def);
  };
});
function handleDefaultResult(payload, def) {
  if (payload.value === void 0) {
    payload.value = def.defaultValue;
  }
  return payload;
}
var $ZodPrefault = /* @__PURE__ */ $constructor("$ZodPrefault", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    if (payload.value === void 0) {
      payload.value = def.defaultValue;
    }
    return def.innerType._zod.run(payload, ctx);
  };
});
var $ZodNonOptional = /* @__PURE__ */ $constructor("$ZodNonOptional", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "values", () => {
    const v = def.innerType._zod.values;
    return v ? new Set([...v].filter((x) => x !== void 0)) : void 0;
  });
  inst._zod.parse = (payload, ctx) => {
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => handleNonOptionalResult(result2, inst));
    }
    return handleNonOptionalResult(result, inst);
  };
});
function handleNonOptionalResult(payload, inst) {
  if (!payload.issues.length && payload.value === void 0) {
    payload.issues.push({
      code: "invalid_type",
      expected: "nonoptional",
      input: payload.value,
      inst
    });
  }
  return payload;
}
var $ZodCatch = /* @__PURE__ */ $constructor("$ZodCatch", (inst, def) => {
  $ZodType.init(inst, def);
  inst._zod.optin = "optional";
  defineLazy(inst._zod, "optout", () => def.innerType._zod.optout);
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then((result2) => {
        payload.value = result2.value;
        if (result2.issues.length) {
          payload.value = def.catchValue({
            ...payload,
            error: {
              issues: result2.issues.map((iss) => finalizeIssue(iss, ctx, config()))
            },
            input: payload.value
          });
          payload.issues = [];
          payload.fallback = true;
        }
        return payload;
      });
    }
    payload.value = result.value;
    if (result.issues.length) {
      payload.value = def.catchValue({
        ...payload,
        error: {
          issues: result.issues.map((iss) => finalizeIssue(iss, ctx, config()))
        },
        input: payload.value
      });
      payload.issues = [];
      payload.fallback = true;
    }
    return payload;
  };
});
var $ZodPipe = /* @__PURE__ */ $constructor("$ZodPipe", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "values", () => def.in._zod.values);
  defineLazy(inst._zod, "optin", () => def.in._zod.optin);
  defineLazy(inst._zod, "optout", () => def.out._zod.optout);
  defineLazy(inst._zod, "propValues", () => def.in._zod.propValues);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      const right = def.out._zod.run(payload, ctx);
      if (right instanceof Promise) {
        return right.then((right2) => handlePipeResult(right2, def.in, ctx));
      }
      return handlePipeResult(right, def.in, ctx);
    }
    const left = def.in._zod.run(payload, ctx);
    if (left instanceof Promise) {
      return left.then((left2) => handlePipeResult(left2, def.out, ctx));
    }
    return handlePipeResult(left, def.out, ctx);
  };
});
function handlePipeResult(left, next, ctx) {
  if (left.issues.length) {
    left.aborted = true;
    return left;
  }
  return next._zod.run({ value: left.value, issues: left.issues, fallback: left.fallback }, ctx);
}
var $ZodPreprocess = /* @__PURE__ */ $constructor("$ZodPreprocess", (inst, def) => {
  $ZodPipe.init(inst, def);
});
var $ZodReadonly = /* @__PURE__ */ $constructor("$ZodReadonly", (inst, def) => {
  $ZodType.init(inst, def);
  defineLazy(inst._zod, "propValues", () => def.innerType._zod.propValues);
  defineLazy(inst._zod, "values", () => def.innerType._zod.values);
  defineLazy(inst._zod, "optin", () => def.innerType?._zod?.optin);
  defineLazy(inst._zod, "optout", () => def.innerType?._zod?.optout);
  inst._zod.parse = (payload, ctx) => {
    if (ctx.direction === "backward") {
      return def.innerType._zod.run(payload, ctx);
    }
    const result = def.innerType._zod.run(payload, ctx);
    if (result instanceof Promise) {
      return result.then(handleReadonlyResult);
    }
    return handleReadonlyResult(result);
  };
});
function handleReadonlyResult(payload) {
  payload.value = Object.freeze(payload.value);
  return payload;
}
var $ZodCustom = /* @__PURE__ */ $constructor("$ZodCustom", (inst, def) => {
  $ZodCheck.init(inst, def);
  $ZodType.init(inst, def);
  inst._zod.parse = (payload, _) => {
    return payload;
  };
  inst._zod.check = (payload) => {
    const input = payload.value;
    const r = def.fn(input);
    if (r instanceof Promise) {
      return r.then((r2) => handleRefineResult(r2, payload, input, inst));
    }
    handleRefineResult(r, payload, input, inst);
    return;
  };
});
function handleRefineResult(result, payload, input, inst) {
  if (!result) {
    const _iss = {
      code: "custom",
      input,
      inst,
      // incorporates params.error into issue reporting
      path: [...inst._zod.def.path ?? []],
      // incorporates params.error into issue reporting
      continue: !inst._zod.def.abort
      // params: inst._zod.def.params,
    };
    if (inst._zod.def.params)
      _iss.params = inst._zod.def.params;
    payload.issues.push(issue(_iss));
  }
}

// mcp/node_modules/zod/v4/locales/en.js
var error = () => {
  const Sizable = {
    string: { unit: "characters", verb: "to have" },
    file: { unit: "bytes", verb: "to have" },
    array: { unit: "items", verb: "to have" },
    set: { unit: "items", verb: "to have" },
    map: { unit: "entries", verb: "to have" }
  };
  function getSizing(origin) {
    return Sizable[origin] ?? null;
  }
  const FormatDictionary = {
    regex: "input",
    email: "email address",
    url: "URL",
    emoji: "emoji",
    uuid: "UUID",
    uuidv4: "UUIDv4",
    uuidv6: "UUIDv6",
    nanoid: "nanoid",
    guid: "GUID",
    cuid: "cuid",
    cuid2: "cuid2",
    ulid: "ULID",
    xid: "XID",
    ksuid: "KSUID",
    datetime: "ISO datetime",
    date: "ISO date",
    time: "ISO time",
    duration: "ISO duration",
    ipv4: "IPv4 address",
    ipv6: "IPv6 address",
    mac: "MAC address",
    cidrv4: "IPv4 range",
    cidrv6: "IPv6 range",
    base64: "base64-encoded string",
    base64url: "base64url-encoded string",
    json_string: "JSON string",
    e164: "E.164 number",
    jwt: "JWT",
    template_literal: "input"
  };
  const TypeDictionary = {
    // Compatibility: "nan" -> "NaN" for display
    nan: "NaN"
    // All other type names omitted - they fall back to raw values via ?? operator
  };
  return (issue2) => {
    switch (issue2.code) {
      case "invalid_type": {
        const expected = TypeDictionary[issue2.expected] ?? issue2.expected;
        const receivedType = parsedType(issue2.input);
        const received = TypeDictionary[receivedType] ?? receivedType;
        return `Invalid input: expected ${expected}, received ${received}`;
      }
      case "invalid_value":
        if (issue2.values.length === 1)
          return `Invalid input: expected ${stringifyPrimitive(issue2.values[0])}`;
        return `Invalid option: expected one of ${joinValues(issue2.values, "|")}`;
      case "too_big": {
        const adj = issue2.inclusive ? "<=" : "<";
        const sizing = getSizing(issue2.origin);
        if (sizing)
          return `Too big: expected ${issue2.origin ?? "value"} to have ${adj}${issue2.maximum.toString()} ${sizing.unit ?? "elements"}`;
        return `Too big: expected ${issue2.origin ?? "value"} to be ${adj}${issue2.maximum.toString()}`;
      }
      case "too_small": {
        const adj = issue2.inclusive ? ">=" : ">";
        const sizing = getSizing(issue2.origin);
        if (sizing) {
          return `Too small: expected ${issue2.origin} to have ${adj}${issue2.minimum.toString()} ${sizing.unit}`;
        }
        return `Too small: expected ${issue2.origin} to be ${adj}${issue2.minimum.toString()}`;
      }
      case "invalid_format": {
        const _issue = issue2;
        if (_issue.format === "starts_with") {
          return `Invalid string: must start with "${_issue.prefix}"`;
        }
        if (_issue.format === "ends_with")
          return `Invalid string: must end with "${_issue.suffix}"`;
        if (_issue.format === "includes")
          return `Invalid string: must include "${_issue.includes}"`;
        if (_issue.format === "regex")
          return `Invalid string: must match pattern ${_issue.pattern}`;
        return `Invalid ${FormatDictionary[_issue.format] ?? issue2.format}`;
      }
      case "not_multiple_of":
        return `Invalid number: must be a multiple of ${issue2.divisor}`;
      case "unrecognized_keys":
        return `Unrecognized key${issue2.keys.length > 1 ? "s" : ""}: ${joinValues(issue2.keys, ", ")}`;
      case "invalid_key":
        return `Invalid key in ${issue2.origin}`;
      case "invalid_union":
        if (issue2.options && Array.isArray(issue2.options) && issue2.options.length > 0) {
          const opts = issue2.options.map((o) => `'${o}'`).join(" | ");
          return `Invalid discriminator value. Expected ${opts}`;
        }
        return "Invalid input";
      case "invalid_element":
        return `Invalid value in ${issue2.origin}`;
      default:
        return `Invalid input`;
    }
  };
};
function en_default() {
  return {
    localeError: error()
  };
}

// mcp/node_modules/zod/v4/core/registries.js
var _a2;
var $output = Symbol("ZodOutput");
var $input = Symbol("ZodInput");
var $ZodRegistry = class {
  constructor() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
  }
  add(schema, ..._meta) {
    const meta2 = _meta[0];
    this._map.set(schema, meta2);
    if (meta2 && typeof meta2 === "object" && "id" in meta2) {
      this._idmap.set(meta2.id, schema);
    }
    return this;
  }
  clear() {
    this._map = /* @__PURE__ */ new WeakMap();
    this._idmap = /* @__PURE__ */ new Map();
    return this;
  }
  remove(schema) {
    const meta2 = this._map.get(schema);
    if (meta2 && typeof meta2 === "object" && "id" in meta2) {
      this._idmap.delete(meta2.id);
    }
    this._map.delete(schema);
    return this;
  }
  get(schema) {
    const p = schema._zod.parent;
    if (p) {
      const pm = { ...this.get(p) ?? {} };
      delete pm.id;
      const f = { ...pm, ...this._map.get(schema) };
      return Object.keys(f).length ? f : void 0;
    }
    return this._map.get(schema);
  }
  has(schema) {
    return this._map.has(schema);
  }
};
function registry() {
  return new $ZodRegistry();
}
(_a2 = globalThis).__zod_globalRegistry ?? (_a2.__zod_globalRegistry = registry());
var globalRegistry = globalThis.__zod_globalRegistry;

// mcp/node_modules/zod/v4/core/api.js
// @__NO_SIDE_EFFECTS__
function _string(Class2, params) {
  return new Class2({
    type: "string",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _email(Class2, params) {
  return new Class2({
    type: "string",
    format: "email",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _guid(Class2, params) {
  return new Class2({
    type: "string",
    format: "guid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v4",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v6",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uuidv7(Class2, params) {
  return new Class2({
    type: "string",
    format: "uuid",
    check: "string_format",
    abort: false,
    version: "v7",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _url(Class2, params) {
  return new Class2({
    type: "string",
    format: "url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _emoji2(Class2, params) {
  return new Class2({
    type: "string",
    format: "emoji",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _nanoid(Class2, params) {
  return new Class2({
    type: "string",
    format: "nanoid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cuid2(Class2, params) {
  return new Class2({
    type: "string",
    format: "cuid2",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ulid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ulid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _xid(Class2, params) {
  return new Class2({
    type: "string",
    format: "xid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ksuid(Class2, params) {
  return new Class2({
    type: "string",
    format: "ksuid",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _ipv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "ipv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv4(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv4",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _cidrv6(Class2, params) {
  return new Class2({
    type: "string",
    format: "cidrv6",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _base64url(Class2, params) {
  return new Class2({
    type: "string",
    format: "base64url",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _e164(Class2, params) {
  return new Class2({
    type: "string",
    format: "e164",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _jwt(Class2, params) {
  return new Class2({
    type: "string",
    format: "jwt",
    check: "string_format",
    abort: false,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDateTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "datetime",
    check: "string_format",
    offset: false,
    local: false,
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDate(Class2, params) {
  return new Class2({
    type: "string",
    format: "date",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoTime(Class2, params) {
  return new Class2({
    type: "string",
    format: "time",
    check: "string_format",
    precision: null,
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _isoDuration(Class2, params) {
  return new Class2({
    type: "string",
    format: "duration",
    check: "string_format",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _number(Class2, params) {
  return new Class2({
    type: "number",
    checks: [],
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _int(Class2, params) {
  return new Class2({
    type: "number",
    check: "number_format",
    abort: false,
    format: "safeint",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _boolean(Class2, params) {
  return new Class2({
    type: "boolean",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _null2(Class2, params) {
  return new Class2({
    type: "null",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _unknown(Class2) {
  return new Class2({
    type: "unknown"
  });
}
// @__NO_SIDE_EFFECTS__
function _never(Class2, params) {
  return new Class2({
    type: "never",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _lt(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _lte(value, params) {
  return new $ZodCheckLessThan({
    check: "less_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _gt(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: false
  });
}
// @__NO_SIDE_EFFECTS__
function _gte(value, params) {
  return new $ZodCheckGreaterThan({
    check: "greater_than",
    ...normalizeParams(params),
    value,
    inclusive: true
  });
}
// @__NO_SIDE_EFFECTS__
function _multipleOf(value, params) {
  return new $ZodCheckMultipleOf({
    check: "multiple_of",
    ...normalizeParams(params),
    value
  });
}
// @__NO_SIDE_EFFECTS__
function _maxLength(maximum, params) {
  const ch = new $ZodCheckMaxLength({
    check: "max_length",
    ...normalizeParams(params),
    maximum
  });
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _minLength(minimum, params) {
  return new $ZodCheckMinLength({
    check: "min_length",
    ...normalizeParams(params),
    minimum
  });
}
// @__NO_SIDE_EFFECTS__
function _length(length, params) {
  return new $ZodCheckLengthEquals({
    check: "length_equals",
    ...normalizeParams(params),
    length
  });
}
// @__NO_SIDE_EFFECTS__
function _regex(pattern, params) {
  return new $ZodCheckRegex({
    check: "string_format",
    format: "regex",
    ...normalizeParams(params),
    pattern
  });
}
// @__NO_SIDE_EFFECTS__
function _lowercase(params) {
  return new $ZodCheckLowerCase({
    check: "string_format",
    format: "lowercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _uppercase(params) {
  return new $ZodCheckUpperCase({
    check: "string_format",
    format: "uppercase",
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _includes(includes, params) {
  return new $ZodCheckIncludes({
    check: "string_format",
    format: "includes",
    ...normalizeParams(params),
    includes
  });
}
// @__NO_SIDE_EFFECTS__
function _startsWith(prefix, params) {
  return new $ZodCheckStartsWith({
    check: "string_format",
    format: "starts_with",
    ...normalizeParams(params),
    prefix
  });
}
// @__NO_SIDE_EFFECTS__
function _endsWith(suffix, params) {
  return new $ZodCheckEndsWith({
    check: "string_format",
    format: "ends_with",
    ...normalizeParams(params),
    suffix
  });
}
// @__NO_SIDE_EFFECTS__
function _overwrite(tx) {
  return new $ZodCheckOverwrite({
    check: "overwrite",
    tx
  });
}
// @__NO_SIDE_EFFECTS__
function _normalize(form) {
  return /* @__PURE__ */ _overwrite((input) => input.normalize(form));
}
// @__NO_SIDE_EFFECTS__
function _trim() {
  return /* @__PURE__ */ _overwrite((input) => input.trim());
}
// @__NO_SIDE_EFFECTS__
function _toLowerCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toLowerCase());
}
// @__NO_SIDE_EFFECTS__
function _toUpperCase() {
  return /* @__PURE__ */ _overwrite((input) => input.toUpperCase());
}
// @__NO_SIDE_EFFECTS__
function _slugify() {
  return /* @__PURE__ */ _overwrite((input) => slugify(input));
}
// @__NO_SIDE_EFFECTS__
function _array(Class2, element, params) {
  return new Class2({
    type: "array",
    element,
    // get element() {
    //   return element;
    // },
    ...normalizeParams(params)
  });
}
// @__NO_SIDE_EFFECTS__
function _custom(Class2, fn, _params) {
  const norm = normalizeParams(_params);
  norm.abort ?? (norm.abort = true);
  const schema = new Class2({
    type: "custom",
    check: "custom",
    fn,
    ...norm
  });
  return schema;
}
// @__NO_SIDE_EFFECTS__
function _refine(Class2, fn, _params) {
  const schema = new Class2({
    type: "custom",
    check: "custom",
    fn,
    ...normalizeParams(_params)
  });
  return schema;
}
// @__NO_SIDE_EFFECTS__
function _superRefine(fn, params) {
  const ch = /* @__PURE__ */ _check((payload) => {
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(issue(issue2, payload.value, ch._zod.def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        _issue.input ?? (_issue.input = payload.value);
        _issue.inst ?? (_issue.inst = ch);
        _issue.continue ?? (_issue.continue = !ch._zod.def.abort);
        payload.issues.push(issue(_issue));
      }
    };
    return fn(payload.value, payload);
  }, params);
  return ch;
}
// @__NO_SIDE_EFFECTS__
function _check(fn, params) {
  const ch = new $ZodCheck({
    check: "custom",
    ...normalizeParams(params)
  });
  ch._zod.check = fn;
  return ch;
}

// mcp/node_modules/zod/v4/core/to-json-schema.js
function initializeContext(params) {
  let target = params?.target ?? "draft-2020-12";
  if (target === "draft-4")
    target = "draft-04";
  if (target === "draft-7")
    target = "draft-07";
  return {
    processors: params.processors ?? {},
    metadataRegistry: params?.metadata ?? globalRegistry,
    target,
    unrepresentable: params?.unrepresentable ?? "throw",
    override: params?.override ?? (() => {
    }),
    io: params?.io ?? "output",
    counter: 0,
    seen: /* @__PURE__ */ new Map(),
    cycles: params?.cycles ?? "ref",
    reused: params?.reused ?? "inline",
    external: params?.external ?? void 0
  };
}
function process2(schema, ctx, _params = { path: [], schemaPath: [] }) {
  var _a3;
  const def = schema._zod.def;
  const seen = ctx.seen.get(schema);
  if (seen) {
    seen.count++;
    const isCycle = _params.schemaPath.includes(schema);
    if (isCycle) {
      seen.cycle = _params.path;
    }
    return seen.schema;
  }
  const result = { schema: {}, count: 1, cycle: void 0, path: _params.path };
  ctx.seen.set(schema, result);
  const overrideSchema = schema._zod.toJSONSchema?.();
  if (overrideSchema) {
    result.schema = overrideSchema;
  } else {
    const params = {
      ..._params,
      schemaPath: [..._params.schemaPath, schema],
      path: _params.path
    };
    if (schema._zod.processJSONSchema) {
      schema._zod.processJSONSchema(ctx, result.schema, params);
    } else {
      const _json = result.schema;
      const processor = ctx.processors[def.type];
      if (!processor) {
        throw new Error(`[toJSONSchema]: Non-representable type encountered: ${def.type}`);
      }
      processor(schema, ctx, _json, params);
    }
    const parent = schema._zod.parent;
    if (parent) {
      if (!result.ref)
        result.ref = parent;
      process2(parent, ctx, params);
      ctx.seen.get(parent).isParent = true;
    }
  }
  const meta2 = ctx.metadataRegistry.get(schema);
  if (meta2)
    Object.assign(result.schema, meta2);
  if (ctx.io === "input" && isTransforming(schema)) {
    delete result.schema.examples;
    delete result.schema.default;
  }
  if (ctx.io === "input" && "_prefault" in result.schema)
    (_a3 = result.schema).default ?? (_a3.default = result.schema._prefault);
  delete result.schema._prefault;
  const _result = ctx.seen.get(schema);
  return _result.schema;
}
function extractDefs(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const idToSchema = /* @__PURE__ */ new Map();
  for (const entry of ctx.seen.entries()) {
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      const existing = idToSchema.get(id);
      if (existing && existing !== entry[0]) {
        throw new Error(`Duplicate schema id "${id}" detected during JSON Schema conversion. Two different schemas cannot share the same id when converted together.`);
      }
      idToSchema.set(id, entry[0]);
    }
  }
  const makeURI = (entry) => {
    const defsSegment = ctx.target === "draft-2020-12" ? "$defs" : "definitions";
    if (ctx.external) {
      const externalId = ctx.external.registry.get(entry[0])?.id;
      const uriGenerator = ctx.external.uri ?? ((id2) => id2);
      if (externalId) {
        return { ref: uriGenerator(externalId) };
      }
      const id = entry[1].defId ?? entry[1].schema.id ?? `schema${ctx.counter++}`;
      entry[1].defId = id;
      return { defId: id, ref: `${uriGenerator("__shared")}#/${defsSegment}/${id}` };
    }
    if (entry[1] === root) {
      return { ref: "#" };
    }
    const uriPrefix = `#`;
    const defUriPrefix = `${uriPrefix}/${defsSegment}/`;
    const defId = entry[1].schema.id ?? `__schema${ctx.counter++}`;
    return { defId, ref: defUriPrefix + defId };
  };
  const extractToDef = (entry) => {
    if (entry[1].schema.$ref) {
      return;
    }
    const seen = entry[1];
    const { ref, defId } = makeURI(entry);
    seen.def = { ...seen.schema };
    if (defId)
      seen.defId = defId;
    const schema2 = seen.schema;
    for (const key in schema2) {
      delete schema2[key];
    }
    schema2.$ref = ref;
  };
  if (ctx.cycles === "throw") {
    for (const entry of ctx.seen.entries()) {
      const seen = entry[1];
      if (seen.cycle) {
        throw new Error(`Cycle detected: #/${seen.cycle?.join("/")}/<root>

Set the \`cycles\` parameter to \`"ref"\` to resolve cyclical schemas with defs.`);
      }
    }
  }
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (schema === entry[0]) {
      extractToDef(entry);
      continue;
    }
    if (ctx.external) {
      const ext = ctx.external.registry.get(entry[0])?.id;
      if (schema !== entry[0] && ext) {
        extractToDef(entry);
        continue;
      }
    }
    const id = ctx.metadataRegistry.get(entry[0])?.id;
    if (id) {
      extractToDef(entry);
      continue;
    }
    if (seen.cycle) {
      extractToDef(entry);
      continue;
    }
    if (seen.count > 1) {
      if (ctx.reused === "ref") {
        extractToDef(entry);
        continue;
      }
    }
  }
}
function finalize(ctx, schema) {
  const root = ctx.seen.get(schema);
  if (!root)
    throw new Error("Unprocessed schema. This is a bug in Zod.");
  const flattenRef = (zodSchema) => {
    const seen = ctx.seen.get(zodSchema);
    if (seen.ref === null)
      return;
    const schema2 = seen.def ?? seen.schema;
    const _cached = { ...schema2 };
    const ref = seen.ref;
    seen.ref = null;
    if (ref) {
      flattenRef(ref);
      const refSeen = ctx.seen.get(ref);
      const refSchema = refSeen.schema;
      if (refSchema.$ref && (ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0")) {
        schema2.allOf = schema2.allOf ?? [];
        schema2.allOf.push(refSchema);
      } else {
        Object.assign(schema2, refSchema);
      }
      Object.assign(schema2, _cached);
      const isParentRef = zodSchema._zod.parent === ref;
      if (isParentRef) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (!(key in _cached)) {
            delete schema2[key];
          }
        }
      }
      if (refSchema.$ref && refSeen.def) {
        for (const key in schema2) {
          if (key === "$ref" || key === "allOf")
            continue;
          if (key in refSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(refSeen.def[key])) {
            delete schema2[key];
          }
        }
      }
    }
    const parent = zodSchema._zod.parent;
    if (parent && parent !== ref) {
      flattenRef(parent);
      const parentSeen = ctx.seen.get(parent);
      if (parentSeen?.schema.$ref) {
        schema2.$ref = parentSeen.schema.$ref;
        if (parentSeen.def) {
          for (const key in schema2) {
            if (key === "$ref" || key === "allOf")
              continue;
            if (key in parentSeen.def && JSON.stringify(schema2[key]) === JSON.stringify(parentSeen.def[key])) {
              delete schema2[key];
            }
          }
        }
      }
    }
    ctx.override({
      zodSchema,
      jsonSchema: schema2,
      path: seen.path ?? []
    });
  };
  for (const entry of [...ctx.seen.entries()].reverse()) {
    flattenRef(entry[0]);
  }
  const result = {};
  if (ctx.target === "draft-2020-12") {
    result.$schema = "https://json-schema.org/draft/2020-12/schema";
  } else if (ctx.target === "draft-07") {
    result.$schema = "http://json-schema.org/draft-07/schema#";
  } else if (ctx.target === "draft-04") {
    result.$schema = "http://json-schema.org/draft-04/schema#";
  } else if (ctx.target === "openapi-3.0") {
  } else {
  }
  if (ctx.external?.uri) {
    const id = ctx.external.registry.get(schema)?.id;
    if (!id)
      throw new Error("Schema is missing an `id` property");
    result.$id = ctx.external.uri(id);
  }
  Object.assign(result, root.def ?? root.schema);
  const rootMetaId = ctx.metadataRegistry.get(schema)?.id;
  if (rootMetaId !== void 0 && result.id === rootMetaId)
    delete result.id;
  const defs = ctx.external?.defs ?? {};
  for (const entry of ctx.seen.entries()) {
    const seen = entry[1];
    if (seen.def && seen.defId) {
      if (seen.def.id === seen.defId)
        delete seen.def.id;
      defs[seen.defId] = seen.def;
    }
  }
  if (ctx.external) {
  } else {
    if (Object.keys(defs).length > 0) {
      if (ctx.target === "draft-2020-12") {
        result.$defs = defs;
      } else {
        result.definitions = defs;
      }
    }
  }
  try {
    const finalized = JSON.parse(JSON.stringify(result));
    Object.defineProperty(finalized, "~standard", {
      value: {
        ...schema["~standard"],
        jsonSchema: {
          input: createStandardJSONSchemaMethod(schema, "input", ctx.processors),
          output: createStandardJSONSchemaMethod(schema, "output", ctx.processors)
        }
      },
      enumerable: false,
      writable: false
    });
    return finalized;
  } catch (_err) {
    throw new Error("Error converting schema to JSON.");
  }
}
function isTransforming(_schema, _ctx) {
  const ctx = _ctx ?? { seen: /* @__PURE__ */ new Set() };
  if (ctx.seen.has(_schema))
    return false;
  ctx.seen.add(_schema);
  const def = _schema._zod.def;
  if (def.type === "transform")
    return true;
  if (def.type === "array")
    return isTransforming(def.element, ctx);
  if (def.type === "set")
    return isTransforming(def.valueType, ctx);
  if (def.type === "lazy")
    return isTransforming(def.getter(), ctx);
  if (def.type === "promise" || def.type === "optional" || def.type === "nonoptional" || def.type === "nullable" || def.type === "readonly" || def.type === "default" || def.type === "prefault") {
    return isTransforming(def.innerType, ctx);
  }
  if (def.type === "intersection") {
    return isTransforming(def.left, ctx) || isTransforming(def.right, ctx);
  }
  if (def.type === "record" || def.type === "map") {
    return isTransforming(def.keyType, ctx) || isTransforming(def.valueType, ctx);
  }
  if (def.type === "pipe") {
    if (_schema._zod.traits.has("$ZodCodec"))
      return true;
    return isTransforming(def.in, ctx) || isTransforming(def.out, ctx);
  }
  if (def.type === "object") {
    for (const key in def.shape) {
      if (isTransforming(def.shape[key], ctx))
        return true;
    }
    return false;
  }
  if (def.type === "union") {
    for (const option of def.options) {
      if (isTransforming(option, ctx))
        return true;
    }
    return false;
  }
  if (def.type === "tuple") {
    for (const item of def.items) {
      if (isTransforming(item, ctx))
        return true;
    }
    if (def.rest && isTransforming(def.rest, ctx))
      return true;
    return false;
  }
  return false;
}
var createToJSONSchemaMethod = (schema, processors = {}) => (params) => {
  const ctx = initializeContext({ ...params, processors });
  process2(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};
var createStandardJSONSchemaMethod = (schema, io, processors = {}) => (params) => {
  const { libraryOptions, target } = params ?? {};
  const ctx = initializeContext({ ...libraryOptions ?? {}, target, io, processors });
  process2(schema, ctx);
  extractDefs(ctx, schema);
  return finalize(ctx, schema);
};

// mcp/node_modules/zod/v4/core/json-schema-processors.js
var formatMap = {
  guid: "uuid",
  url: "uri",
  datetime: "date-time",
  json_string: "json-string",
  regex: ""
  // do not set
};
var stringProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  json.type = "string";
  const { minimum, maximum, format, patterns, contentEncoding } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minLength = minimum;
  if (typeof maximum === "number")
    json.maxLength = maximum;
  if (format) {
    json.format = formatMap[format] ?? format;
    if (json.format === "")
      delete json.format;
    if (format === "time") {
      delete json.format;
    }
  }
  if (contentEncoding)
    json.contentEncoding = contentEncoding;
  if (patterns && patterns.size > 0) {
    const regexes = [...patterns];
    if (regexes.length === 1)
      json.pattern = regexes[0].source;
    else if (regexes.length > 1) {
      json.allOf = [
        ...regexes.map((regex) => ({
          ...ctx.target === "draft-07" || ctx.target === "draft-04" || ctx.target === "openapi-3.0" ? { type: "string" } : {},
          pattern: regex.source
        }))
      ];
    }
  }
};
var numberProcessor = (schema, ctx, _json, _params) => {
  const json = _json;
  const { minimum, maximum, format, multipleOf, exclusiveMaximum, exclusiveMinimum } = schema._zod.bag;
  if (typeof format === "string" && format.includes("int"))
    json.type = "integer";
  else
    json.type = "number";
  const exMin = typeof exclusiveMinimum === "number" && exclusiveMinimum >= (minimum ?? Number.NEGATIVE_INFINITY);
  const exMax = typeof exclusiveMaximum === "number" && exclusiveMaximum <= (maximum ?? Number.POSITIVE_INFINITY);
  const legacy = ctx.target === "draft-04" || ctx.target === "openapi-3.0";
  if (exMin) {
    if (legacy) {
      json.minimum = exclusiveMinimum;
      json.exclusiveMinimum = true;
    } else {
      json.exclusiveMinimum = exclusiveMinimum;
    }
  } else if (typeof minimum === "number") {
    json.minimum = minimum;
  }
  if (exMax) {
    if (legacy) {
      json.maximum = exclusiveMaximum;
      json.exclusiveMaximum = true;
    } else {
      json.exclusiveMaximum = exclusiveMaximum;
    }
  } else if (typeof maximum === "number") {
    json.maximum = maximum;
  }
  if (typeof multipleOf === "number")
    json.multipleOf = multipleOf;
};
var booleanProcessor = (_schema, _ctx, json, _params) => {
  json.type = "boolean";
};
var nullProcessor = (_schema, ctx, json, _params) => {
  if (ctx.target === "openapi-3.0") {
    json.type = "string";
    json.nullable = true;
    json.enum = [null];
  } else {
    json.type = "null";
  }
};
var neverProcessor = (_schema, _ctx, json, _params) => {
  json.not = {};
};
var unknownProcessor = (_schema, _ctx, _json, _params) => {
};
var enumProcessor = (schema, _ctx, json, _params) => {
  const def = schema._zod.def;
  const values = getEnumValues(def.entries);
  if (values.every((v) => typeof v === "number"))
    json.type = "number";
  if (values.every((v) => typeof v === "string"))
    json.type = "string";
  json.enum = values;
};
var literalProcessor = (schema, ctx, json, _params) => {
  const def = schema._zod.def;
  const vals = [];
  for (const val of def.values) {
    if (val === void 0) {
      if (ctx.unrepresentable === "throw") {
        throw new Error("Literal `undefined` cannot be represented in JSON Schema");
      } else {
      }
    } else if (typeof val === "bigint") {
      if (ctx.unrepresentable === "throw") {
        throw new Error("BigInt literals cannot be represented in JSON Schema");
      } else {
        vals.push(Number(val));
      }
    } else {
      vals.push(val);
    }
  }
  if (vals.length === 0) {
  } else if (vals.length === 1) {
    const val = vals[0];
    json.type = val === null ? "null" : typeof val;
    if (ctx.target === "draft-04" || ctx.target === "openapi-3.0") {
      json.enum = [val];
    } else {
      json.const = val;
    }
  } else {
    if (vals.every((v) => typeof v === "number"))
      json.type = "number";
    if (vals.every((v) => typeof v === "string"))
      json.type = "string";
    if (vals.every((v) => typeof v === "boolean"))
      json.type = "boolean";
    if (vals.every((v) => v === null))
      json.type = "null";
    json.enum = vals;
  }
};
var customProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("Custom types cannot be represented in JSON Schema");
  }
};
var transformProcessor = (_schema, ctx, _json, _params) => {
  if (ctx.unrepresentable === "throw") {
    throw new Error("Transforms cannot be represented in JSON Schema");
  }
};
var arrayProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  const { minimum, maximum } = schema._zod.bag;
  if (typeof minimum === "number")
    json.minItems = minimum;
  if (typeof maximum === "number")
    json.maxItems = maximum;
  json.type = "array";
  json.items = process2(def.element, ctx, {
    ...params,
    path: [...params.path, "items"]
  });
};
var objectProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "object";
  json.properties = {};
  const shape = def.shape;
  for (const key in shape) {
    json.properties[key] = process2(shape[key], ctx, {
      ...params,
      path: [...params.path, "properties", key]
    });
  }
  const allKeys = new Set(Object.keys(shape));
  const requiredKeys = new Set([...allKeys].filter((key) => {
    const v = def.shape[key]._zod;
    if (ctx.io === "input") {
      return v.optin === void 0;
    } else {
      return v.optout === void 0;
    }
  }));
  if (requiredKeys.size > 0) {
    json.required = Array.from(requiredKeys);
  }
  if (def.catchall?._zod.def.type === "never") {
    json.additionalProperties = false;
  } else if (!def.catchall) {
    if (ctx.io === "output")
      json.additionalProperties = false;
  } else if (def.catchall) {
    json.additionalProperties = process2(def.catchall, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
};
var unionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const isExclusive = def.inclusive === false;
  const options = def.options.map((x, i) => process2(x, ctx, {
    ...params,
    path: [...params.path, isExclusive ? "oneOf" : "anyOf", i]
  }));
  if (isExclusive) {
    json.oneOf = options;
  } else {
    json.anyOf = options;
  }
};
var intersectionProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const a = process2(def.left, ctx, {
    ...params,
    path: [...params.path, "allOf", 0]
  });
  const b = process2(def.right, ctx, {
    ...params,
    path: [...params.path, "allOf", 1]
  });
  const isSimpleIntersection = (val) => "allOf" in val && Object.keys(val).length === 1;
  const allOf = [
    ...isSimpleIntersection(a) ? a.allOf : [a],
    ...isSimpleIntersection(b) ? b.allOf : [b]
  ];
  json.allOf = allOf;
};
var recordProcessor = (schema, ctx, _json, params) => {
  const json = _json;
  const def = schema._zod.def;
  json.type = "object";
  const keyType = def.keyType;
  const keyBag = keyType._zod.bag;
  const patterns = keyBag?.patterns;
  if (def.mode === "loose" && patterns && patterns.size > 0) {
    const valueSchema = process2(def.valueType, ctx, {
      ...params,
      path: [...params.path, "patternProperties", "*"]
    });
    json.patternProperties = {};
    for (const pattern of patterns) {
      json.patternProperties[pattern.source] = valueSchema;
    }
  } else {
    if (ctx.target === "draft-07" || ctx.target === "draft-2020-12") {
      json.propertyNames = process2(def.keyType, ctx, {
        ...params,
        path: [...params.path, "propertyNames"]
      });
    }
    json.additionalProperties = process2(def.valueType, ctx, {
      ...params,
      path: [...params.path, "additionalProperties"]
    });
  }
  const keyValues = keyType._zod.values;
  if (keyValues) {
    const validKeyValues = [...keyValues].filter((v) => typeof v === "string" || typeof v === "number");
    if (validKeyValues.length > 0) {
      json.required = validKeyValues;
    }
  }
};
var nullableProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  const inner = process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  if (ctx.target === "openapi-3.0") {
    seen.ref = def.innerType;
    json.nullable = true;
  } else {
    json.anyOf = [inner, { type: "null" }];
  }
};
var nonoptionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};
var defaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.default = JSON.parse(JSON.stringify(def.defaultValue));
};
var prefaultProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  if (ctx.io === "input")
    json._prefault = JSON.parse(JSON.stringify(def.defaultValue));
};
var catchProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  let catchValue;
  try {
    catchValue = def.catchValue(void 0);
  } catch {
    throw new Error("Dynamic catch values are not supported in JSON Schema");
  }
  json.default = catchValue;
};
var pipeProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  const inIsTransform = def.in._zod.traits.has("$ZodTransform");
  const innerType = ctx.io === "input" ? inIsTransform ? def.out : def.in : def.out;
  process2(innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = innerType;
};
var readonlyProcessor = (schema, ctx, json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
  json.readOnly = true;
};
var optionalProcessor = (schema, ctx, _json, params) => {
  const def = schema._zod.def;
  process2(def.innerType, ctx, params);
  const seen = ctx.seen.get(schema);
  seen.ref = def.innerType;
};

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/server/zod-compat.js
function isZ4Schema(s) {
  const schema = s;
  return !!schema._zod;
}
function safeParse2(schema, data) {
  if (isZ4Schema(schema)) {
    const result2 = safeParse(schema, data);
    return result2;
  }
  const v3Schema = schema;
  const result = v3Schema.safeParse(data);
  return result;
}
function getObjectShape(schema) {
  if (!schema)
    return void 0;
  let rawShape;
  if (isZ4Schema(schema)) {
    const v4Schema = schema;
    rawShape = v4Schema._zod?.def?.shape;
  } else {
    const v3Schema = schema;
    rawShape = v3Schema.shape;
  }
  if (!rawShape)
    return void 0;
  if (typeof rawShape === "function") {
    try {
      return rawShape();
    } catch {
      return void 0;
    }
  }
  return rawShape;
}
function getLiteralValue(schema) {
  if (isZ4Schema(schema)) {
    const v4Schema = schema;
    const def2 = v4Schema._zod?.def;
    if (def2) {
      if (def2.value !== void 0)
        return def2.value;
      if (Array.isArray(def2.values) && def2.values.length > 0) {
        return def2.values[0];
      }
    }
  }
  const v3Schema = schema;
  const def = v3Schema._def;
  if (def) {
    if (def.value !== void 0)
      return def.value;
    if (Array.isArray(def.values) && def.values.length > 0) {
      return def.values[0];
    }
  }
  const directValue = schema.value;
  if (directValue !== void 0)
    return directValue;
  return void 0;
}

// mcp/node_modules/zod/v4/classic/iso.js
var iso_exports = {};
__export(iso_exports, {
  ZodISODate: () => ZodISODate,
  ZodISODateTime: () => ZodISODateTime,
  ZodISODuration: () => ZodISODuration,
  ZodISOTime: () => ZodISOTime,
  date: () => date2,
  datetime: () => datetime2,
  duration: () => duration2,
  time: () => time2
});
var ZodISODateTime = /* @__PURE__ */ $constructor("ZodISODateTime", (inst, def) => {
  $ZodISODateTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function datetime2(params) {
  return _isoDateTime(ZodISODateTime, params);
}
var ZodISODate = /* @__PURE__ */ $constructor("ZodISODate", (inst, def) => {
  $ZodISODate.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function date2(params) {
  return _isoDate(ZodISODate, params);
}
var ZodISOTime = /* @__PURE__ */ $constructor("ZodISOTime", (inst, def) => {
  $ZodISOTime.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function time2(params) {
  return _isoTime(ZodISOTime, params);
}
var ZodISODuration = /* @__PURE__ */ $constructor("ZodISODuration", (inst, def) => {
  $ZodISODuration.init(inst, def);
  ZodStringFormat.init(inst, def);
});
function duration2(params) {
  return _isoDuration(ZodISODuration, params);
}

// mcp/node_modules/zod/v4/classic/errors.js
var initializer2 = (inst, issues) => {
  $ZodError.init(inst, issues);
  inst.name = "ZodError";
  Object.defineProperties(inst, {
    format: {
      value: (mapper) => formatError(inst, mapper)
      // enumerable: false,
    },
    flatten: {
      value: (mapper) => flattenError(inst, mapper)
      // enumerable: false,
    },
    addIssue: {
      value: (issue2) => {
        inst.issues.push(issue2);
        inst.message = JSON.stringify(inst.issues, jsonStringifyReplacer, 2);
      }
      // enumerable: false,
    },
    addIssues: {
      value: (issues2) => {
        inst.issues.push(...issues2);
        inst.message = JSON.stringify(inst.issues, jsonStringifyReplacer, 2);
      }
      // enumerable: false,
    },
    isEmpty: {
      get() {
        return inst.issues.length === 0;
      }
      // enumerable: false,
    }
  });
};
var ZodRealError = /* @__PURE__ */ $constructor("ZodError", initializer2, {
  Parent: Error
});

// mcp/node_modules/zod/v4/classic/parse.js
var parse2 = /* @__PURE__ */ _parse(ZodRealError);
var parseAsync2 = /* @__PURE__ */ _parseAsync(ZodRealError);
var safeParse3 = /* @__PURE__ */ _safeParse(ZodRealError);
var safeParseAsync2 = /* @__PURE__ */ _safeParseAsync(ZodRealError);
var encode2 = /* @__PURE__ */ _encode(ZodRealError);
var decode2 = /* @__PURE__ */ _decode(ZodRealError);
var encodeAsync2 = /* @__PURE__ */ _encodeAsync(ZodRealError);
var decodeAsync2 = /* @__PURE__ */ _decodeAsync(ZodRealError);
var safeEncode2 = /* @__PURE__ */ _safeEncode(ZodRealError);
var safeDecode2 = /* @__PURE__ */ _safeDecode(ZodRealError);
var safeEncodeAsync2 = /* @__PURE__ */ _safeEncodeAsync(ZodRealError);
var safeDecodeAsync2 = /* @__PURE__ */ _safeDecodeAsync(ZodRealError);

// mcp/node_modules/zod/v4/classic/schemas.js
var _installedGroups = /* @__PURE__ */ new WeakMap();
function _installLazyMethods(inst, group, methods) {
  const proto = Object.getPrototypeOf(inst);
  let installed = _installedGroups.get(proto);
  if (!installed) {
    installed = /* @__PURE__ */ new Set();
    _installedGroups.set(proto, installed);
  }
  if (installed.has(group))
    return;
  installed.add(group);
  for (const key in methods) {
    const fn = methods[key];
    Object.defineProperty(proto, key, {
      configurable: true,
      enumerable: false,
      get() {
        const bound = fn.bind(this);
        Object.defineProperty(this, key, {
          configurable: true,
          writable: true,
          enumerable: true,
          value: bound
        });
        return bound;
      },
      set(v) {
        Object.defineProperty(this, key, {
          configurable: true,
          writable: true,
          enumerable: true,
          value: v
        });
      }
    });
  }
}
var ZodType = /* @__PURE__ */ $constructor("ZodType", (inst, def) => {
  $ZodType.init(inst, def);
  Object.assign(inst["~standard"], {
    jsonSchema: {
      input: createStandardJSONSchemaMethod(inst, "input"),
      output: createStandardJSONSchemaMethod(inst, "output")
    }
  });
  inst.toJSONSchema = createToJSONSchemaMethod(inst, {});
  inst.def = def;
  inst.type = def.type;
  Object.defineProperty(inst, "_def", { value: def });
  inst.parse = (data, params) => parse2(inst, data, params, { callee: inst.parse });
  inst.safeParse = (data, params) => safeParse3(inst, data, params);
  inst.parseAsync = async (data, params) => parseAsync2(inst, data, params, { callee: inst.parseAsync });
  inst.safeParseAsync = async (data, params) => safeParseAsync2(inst, data, params);
  inst.spa = inst.safeParseAsync;
  inst.encode = (data, params) => encode2(inst, data, params);
  inst.decode = (data, params) => decode2(inst, data, params);
  inst.encodeAsync = async (data, params) => encodeAsync2(inst, data, params);
  inst.decodeAsync = async (data, params) => decodeAsync2(inst, data, params);
  inst.safeEncode = (data, params) => safeEncode2(inst, data, params);
  inst.safeDecode = (data, params) => safeDecode2(inst, data, params);
  inst.safeEncodeAsync = async (data, params) => safeEncodeAsync2(inst, data, params);
  inst.safeDecodeAsync = async (data, params) => safeDecodeAsync2(inst, data, params);
  _installLazyMethods(inst, "ZodType", {
    check(...chks) {
      const def2 = this.def;
      return this.clone(util_exports.mergeDefs(def2, {
        checks: [
          ...def2.checks ?? [],
          ...chks.map((ch) => typeof ch === "function" ? { _zod: { check: ch, def: { check: "custom" }, onattach: [] } } : ch)
        ]
      }), { parent: true });
    },
    with(...chks) {
      return this.check(...chks);
    },
    clone(def2, params) {
      return clone(this, def2, params);
    },
    brand() {
      return this;
    },
    register(reg, meta2) {
      reg.add(this, meta2);
      return this;
    },
    refine(check, params) {
      return this.check(refine(check, params));
    },
    superRefine(refinement, params) {
      return this.check(superRefine(refinement, params));
    },
    overwrite(fn) {
      return this.check(_overwrite(fn));
    },
    optional() {
      return optional(this);
    },
    exactOptional() {
      return exactOptional(this);
    },
    nullable() {
      return nullable(this);
    },
    nullish() {
      return optional(nullable(this));
    },
    nonoptional(params) {
      return nonoptional(this, params);
    },
    array() {
      return array(this);
    },
    or(arg) {
      return union([this, arg]);
    },
    and(arg) {
      return intersection(this, arg);
    },
    transform(tx) {
      return pipe(this, transform(tx));
    },
    default(d) {
      return _default(this, d);
    },
    prefault(d) {
      return prefault(this, d);
    },
    catch(params) {
      return _catch(this, params);
    },
    pipe(target) {
      return pipe(this, target);
    },
    readonly() {
      return readonly(this);
    },
    describe(description) {
      const cl = this.clone();
      globalRegistry.add(cl, { description });
      return cl;
    },
    meta(...args) {
      if (args.length === 0)
        return globalRegistry.get(this);
      const cl = this.clone();
      globalRegistry.add(cl, args[0]);
      return cl;
    },
    isOptional() {
      return this.safeParse(void 0).success;
    },
    isNullable() {
      return this.safeParse(null).success;
    },
    apply(fn) {
      return fn(this);
    }
  });
  Object.defineProperty(inst, "description", {
    get() {
      return globalRegistry.get(inst)?.description;
    },
    configurable: true
  });
  return inst;
});
var _ZodString = /* @__PURE__ */ $constructor("_ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => stringProcessor(inst, ctx, json, params);
  const bag = inst._zod.bag;
  inst.format = bag.format ?? null;
  inst.minLength = bag.minimum ?? null;
  inst.maxLength = bag.maximum ?? null;
  _installLazyMethods(inst, "_ZodString", {
    regex(...args) {
      return this.check(_regex(...args));
    },
    includes(...args) {
      return this.check(_includes(...args));
    },
    startsWith(...args) {
      return this.check(_startsWith(...args));
    },
    endsWith(...args) {
      return this.check(_endsWith(...args));
    },
    min(...args) {
      return this.check(_minLength(...args));
    },
    max(...args) {
      return this.check(_maxLength(...args));
    },
    length(...args) {
      return this.check(_length(...args));
    },
    nonempty(...args) {
      return this.check(_minLength(1, ...args));
    },
    lowercase(params) {
      return this.check(_lowercase(params));
    },
    uppercase(params) {
      return this.check(_uppercase(params));
    },
    trim() {
      return this.check(_trim());
    },
    normalize(...args) {
      return this.check(_normalize(...args));
    },
    toLowerCase() {
      return this.check(_toLowerCase());
    },
    toUpperCase() {
      return this.check(_toUpperCase());
    },
    slugify() {
      return this.check(_slugify());
    }
  });
});
var ZodString = /* @__PURE__ */ $constructor("ZodString", (inst, def) => {
  $ZodString.init(inst, def);
  _ZodString.init(inst, def);
  inst.email = (params) => inst.check(_email(ZodEmail, params));
  inst.url = (params) => inst.check(_url(ZodURL, params));
  inst.jwt = (params) => inst.check(_jwt(ZodJWT, params));
  inst.emoji = (params) => inst.check(_emoji2(ZodEmoji, params));
  inst.guid = (params) => inst.check(_guid(ZodGUID, params));
  inst.uuid = (params) => inst.check(_uuid(ZodUUID, params));
  inst.uuidv4 = (params) => inst.check(_uuidv4(ZodUUID, params));
  inst.uuidv6 = (params) => inst.check(_uuidv6(ZodUUID, params));
  inst.uuidv7 = (params) => inst.check(_uuidv7(ZodUUID, params));
  inst.nanoid = (params) => inst.check(_nanoid(ZodNanoID, params));
  inst.guid = (params) => inst.check(_guid(ZodGUID, params));
  inst.cuid = (params) => inst.check(_cuid(ZodCUID, params));
  inst.cuid2 = (params) => inst.check(_cuid2(ZodCUID2, params));
  inst.ulid = (params) => inst.check(_ulid(ZodULID, params));
  inst.base64 = (params) => inst.check(_base64(ZodBase64, params));
  inst.base64url = (params) => inst.check(_base64url(ZodBase64URL, params));
  inst.xid = (params) => inst.check(_xid(ZodXID, params));
  inst.ksuid = (params) => inst.check(_ksuid(ZodKSUID, params));
  inst.ipv4 = (params) => inst.check(_ipv4(ZodIPv4, params));
  inst.ipv6 = (params) => inst.check(_ipv6(ZodIPv6, params));
  inst.cidrv4 = (params) => inst.check(_cidrv4(ZodCIDRv4, params));
  inst.cidrv6 = (params) => inst.check(_cidrv6(ZodCIDRv6, params));
  inst.e164 = (params) => inst.check(_e164(ZodE164, params));
  inst.datetime = (params) => inst.check(datetime2(params));
  inst.date = (params) => inst.check(date2(params));
  inst.time = (params) => inst.check(time2(params));
  inst.duration = (params) => inst.check(duration2(params));
});
function string2(params) {
  return _string(ZodString, params);
}
var ZodStringFormat = /* @__PURE__ */ $constructor("ZodStringFormat", (inst, def) => {
  $ZodStringFormat.init(inst, def);
  _ZodString.init(inst, def);
});
var ZodEmail = /* @__PURE__ */ $constructor("ZodEmail", (inst, def) => {
  $ZodEmail.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodGUID = /* @__PURE__ */ $constructor("ZodGUID", (inst, def) => {
  $ZodGUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodUUID = /* @__PURE__ */ $constructor("ZodUUID", (inst, def) => {
  $ZodUUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodURL = /* @__PURE__ */ $constructor("ZodURL", (inst, def) => {
  $ZodURL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodEmoji = /* @__PURE__ */ $constructor("ZodEmoji", (inst, def) => {
  $ZodEmoji.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNanoID = /* @__PURE__ */ $constructor("ZodNanoID", (inst, def) => {
  $ZodNanoID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID = /* @__PURE__ */ $constructor("ZodCUID", (inst, def) => {
  $ZodCUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCUID2 = /* @__PURE__ */ $constructor("ZodCUID2", (inst, def) => {
  $ZodCUID2.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodULID = /* @__PURE__ */ $constructor("ZodULID", (inst, def) => {
  $ZodULID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodXID = /* @__PURE__ */ $constructor("ZodXID", (inst, def) => {
  $ZodXID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodKSUID = /* @__PURE__ */ $constructor("ZodKSUID", (inst, def) => {
  $ZodKSUID.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv4 = /* @__PURE__ */ $constructor("ZodIPv4", (inst, def) => {
  $ZodIPv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodIPv6 = /* @__PURE__ */ $constructor("ZodIPv6", (inst, def) => {
  $ZodIPv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv4 = /* @__PURE__ */ $constructor("ZodCIDRv4", (inst, def) => {
  $ZodCIDRv4.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodCIDRv6 = /* @__PURE__ */ $constructor("ZodCIDRv6", (inst, def) => {
  $ZodCIDRv6.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64 = /* @__PURE__ */ $constructor("ZodBase64", (inst, def) => {
  $ZodBase64.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodBase64URL = /* @__PURE__ */ $constructor("ZodBase64URL", (inst, def) => {
  $ZodBase64URL.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodE164 = /* @__PURE__ */ $constructor("ZodE164", (inst, def) => {
  $ZodE164.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodJWT = /* @__PURE__ */ $constructor("ZodJWT", (inst, def) => {
  $ZodJWT.init(inst, def);
  ZodStringFormat.init(inst, def);
});
var ZodNumber = /* @__PURE__ */ $constructor("ZodNumber", (inst, def) => {
  $ZodNumber.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => numberProcessor(inst, ctx, json, params);
  _installLazyMethods(inst, "ZodNumber", {
    gt(value, params) {
      return this.check(_gt(value, params));
    },
    gte(value, params) {
      return this.check(_gte(value, params));
    },
    min(value, params) {
      return this.check(_gte(value, params));
    },
    lt(value, params) {
      return this.check(_lt(value, params));
    },
    lte(value, params) {
      return this.check(_lte(value, params));
    },
    max(value, params) {
      return this.check(_lte(value, params));
    },
    int(params) {
      return this.check(int(params));
    },
    safe(params) {
      return this.check(int(params));
    },
    positive(params) {
      return this.check(_gt(0, params));
    },
    nonnegative(params) {
      return this.check(_gte(0, params));
    },
    negative(params) {
      return this.check(_lt(0, params));
    },
    nonpositive(params) {
      return this.check(_lte(0, params));
    },
    multipleOf(value, params) {
      return this.check(_multipleOf(value, params));
    },
    step(value, params) {
      return this.check(_multipleOf(value, params));
    },
    finite() {
      return this;
    }
  });
  const bag = inst._zod.bag;
  inst.minValue = Math.max(bag.minimum ?? Number.NEGATIVE_INFINITY, bag.exclusiveMinimum ?? Number.NEGATIVE_INFINITY) ?? null;
  inst.maxValue = Math.min(bag.maximum ?? Number.POSITIVE_INFINITY, bag.exclusiveMaximum ?? Number.POSITIVE_INFINITY) ?? null;
  inst.isInt = (bag.format ?? "").includes("int") || Number.isSafeInteger(bag.multipleOf ?? 0.5);
  inst.isFinite = true;
  inst.format = bag.format ?? null;
});
function number2(params) {
  return _number(ZodNumber, params);
}
var ZodNumberFormat = /* @__PURE__ */ $constructor("ZodNumberFormat", (inst, def) => {
  $ZodNumberFormat.init(inst, def);
  ZodNumber.init(inst, def);
});
function int(params) {
  return _int(ZodNumberFormat, params);
}
var ZodBoolean = /* @__PURE__ */ $constructor("ZodBoolean", (inst, def) => {
  $ZodBoolean.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => booleanProcessor(inst, ctx, json, params);
});
function boolean2(params) {
  return _boolean(ZodBoolean, params);
}
var ZodNull = /* @__PURE__ */ $constructor("ZodNull", (inst, def) => {
  $ZodNull.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullProcessor(inst, ctx, json, params);
});
function _null3(params) {
  return _null2(ZodNull, params);
}
var ZodUnknown = /* @__PURE__ */ $constructor("ZodUnknown", (inst, def) => {
  $ZodUnknown.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unknownProcessor(inst, ctx, json, params);
});
function unknown() {
  return _unknown(ZodUnknown);
}
var ZodNever = /* @__PURE__ */ $constructor("ZodNever", (inst, def) => {
  $ZodNever.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => neverProcessor(inst, ctx, json, params);
});
function never(params) {
  return _never(ZodNever, params);
}
var ZodArray = /* @__PURE__ */ $constructor("ZodArray", (inst, def) => {
  $ZodArray.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => arrayProcessor(inst, ctx, json, params);
  inst.element = def.element;
  _installLazyMethods(inst, "ZodArray", {
    min(n, params) {
      return this.check(_minLength(n, params));
    },
    nonempty(params) {
      return this.check(_minLength(1, params));
    },
    max(n, params) {
      return this.check(_maxLength(n, params));
    },
    length(n, params) {
      return this.check(_length(n, params));
    },
    unwrap() {
      return this.element;
    }
  });
});
function array(element, params) {
  return _array(ZodArray, element, params);
}
var ZodObject = /* @__PURE__ */ $constructor("ZodObject", (inst, def) => {
  $ZodObjectJIT.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => objectProcessor(inst, ctx, json, params);
  util_exports.defineLazy(inst, "shape", () => {
    return def.shape;
  });
  _installLazyMethods(inst, "ZodObject", {
    keyof() {
      return _enum(Object.keys(this._zod.def.shape));
    },
    catchall(catchall) {
      return this.clone({ ...this._zod.def, catchall });
    },
    passthrough() {
      return this.clone({ ...this._zod.def, catchall: unknown() });
    },
    loose() {
      return this.clone({ ...this._zod.def, catchall: unknown() });
    },
    strict() {
      return this.clone({ ...this._zod.def, catchall: never() });
    },
    strip() {
      return this.clone({ ...this._zod.def, catchall: void 0 });
    },
    extend(incoming) {
      return util_exports.extend(this, incoming);
    },
    safeExtend(incoming) {
      return util_exports.safeExtend(this, incoming);
    },
    merge(other) {
      return util_exports.merge(this, other);
    },
    pick(mask) {
      return util_exports.pick(this, mask);
    },
    omit(mask) {
      return util_exports.omit(this, mask);
    },
    partial(...args) {
      return util_exports.partial(ZodOptional, this, args[0]);
    },
    required(...args) {
      return util_exports.required(ZodNonOptional, this, args[0]);
    }
  });
});
function object2(shape, params) {
  const def = {
    type: "object",
    shape: shape ?? {},
    ...util_exports.normalizeParams(params)
  };
  return new ZodObject(def);
}
function looseObject(shape, params) {
  return new ZodObject({
    type: "object",
    shape,
    catchall: unknown(),
    ...util_exports.normalizeParams(params)
  });
}
var ZodUnion = /* @__PURE__ */ $constructor("ZodUnion", (inst, def) => {
  $ZodUnion.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => unionProcessor(inst, ctx, json, params);
  inst.options = def.options;
});
function union(options, params) {
  return new ZodUnion({
    type: "union",
    options,
    ...util_exports.normalizeParams(params)
  });
}
var ZodDiscriminatedUnion = /* @__PURE__ */ $constructor("ZodDiscriminatedUnion", (inst, def) => {
  ZodUnion.init(inst, def);
  $ZodDiscriminatedUnion.init(inst, def);
});
function discriminatedUnion(discriminator, options, params) {
  return new ZodDiscriminatedUnion({
    type: "union",
    options,
    discriminator,
    ...util_exports.normalizeParams(params)
  });
}
var ZodIntersection = /* @__PURE__ */ $constructor("ZodIntersection", (inst, def) => {
  $ZodIntersection.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => intersectionProcessor(inst, ctx, json, params);
});
function intersection(left, right) {
  return new ZodIntersection({
    type: "intersection",
    left,
    right
  });
}
var ZodRecord = /* @__PURE__ */ $constructor("ZodRecord", (inst, def) => {
  $ZodRecord.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => recordProcessor(inst, ctx, json, params);
  inst.keyType = def.keyType;
  inst.valueType = def.valueType;
});
function record(keyType, valueType, params) {
  if (!valueType || !valueType._zod) {
    return new ZodRecord({
      type: "record",
      keyType: string2(),
      valueType: keyType,
      ...util_exports.normalizeParams(valueType)
    });
  }
  return new ZodRecord({
    type: "record",
    keyType,
    valueType,
    ...util_exports.normalizeParams(params)
  });
}
var ZodEnum = /* @__PURE__ */ $constructor("ZodEnum", (inst, def) => {
  $ZodEnum.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => enumProcessor(inst, ctx, json, params);
  inst.enum = def.entries;
  inst.options = Object.values(def.entries);
  const keys = new Set(Object.keys(def.entries));
  inst.extract = (values, params) => {
    const newEntries = {};
    for (const value of values) {
      if (keys.has(value)) {
        newEntries[value] = def.entries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...util_exports.normalizeParams(params),
      entries: newEntries
    });
  };
  inst.exclude = (values, params) => {
    const newEntries = { ...def.entries };
    for (const value of values) {
      if (keys.has(value)) {
        delete newEntries[value];
      } else
        throw new Error(`Key ${value} not found in enum`);
    }
    return new ZodEnum({
      ...def,
      checks: [],
      ...util_exports.normalizeParams(params),
      entries: newEntries
    });
  };
});
function _enum(values, params) {
  const entries = Array.isArray(values) ? Object.fromEntries(values.map((v) => [v, v])) : values;
  return new ZodEnum({
    type: "enum",
    entries,
    ...util_exports.normalizeParams(params)
  });
}
var ZodLiteral = /* @__PURE__ */ $constructor("ZodLiteral", (inst, def) => {
  $ZodLiteral.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => literalProcessor(inst, ctx, json, params);
  inst.values = new Set(def.values);
  Object.defineProperty(inst, "value", {
    get() {
      if (def.values.length > 1) {
        throw new Error("This schema contains multiple valid literal values. Use `.values` instead.");
      }
      return def.values[0];
    }
  });
});
function literal(value, params) {
  return new ZodLiteral({
    type: "literal",
    values: Array.isArray(value) ? value : [value],
    ...util_exports.normalizeParams(params)
  });
}
var ZodTransform = /* @__PURE__ */ $constructor("ZodTransform", (inst, def) => {
  $ZodTransform.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => transformProcessor(inst, ctx, json, params);
  inst._zod.parse = (payload, _ctx) => {
    if (_ctx.direction === "backward") {
      throw new $ZodEncodeError(inst.constructor.name);
    }
    payload.addIssue = (issue2) => {
      if (typeof issue2 === "string") {
        payload.issues.push(util_exports.issue(issue2, payload.value, def));
      } else {
        const _issue = issue2;
        if (_issue.fatal)
          _issue.continue = false;
        _issue.code ?? (_issue.code = "custom");
        _issue.input ?? (_issue.input = payload.value);
        _issue.inst ?? (_issue.inst = inst);
        payload.issues.push(util_exports.issue(_issue));
      }
    };
    const output = def.transform(payload.value, payload);
    if (output instanceof Promise) {
      return output.then((output2) => {
        payload.value = output2;
        payload.fallback = true;
        return payload;
      });
    }
    payload.value = output;
    payload.fallback = true;
    return payload;
  };
});
function transform(fn) {
  return new ZodTransform({
    type: "transform",
    transform: fn
  });
}
var ZodOptional = /* @__PURE__ */ $constructor("ZodOptional", (inst, def) => {
  $ZodOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function optional(innerType) {
  return new ZodOptional({
    type: "optional",
    innerType
  });
}
var ZodExactOptional = /* @__PURE__ */ $constructor("ZodExactOptional", (inst, def) => {
  $ZodExactOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => optionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function exactOptional(innerType) {
  return new ZodExactOptional({
    type: "optional",
    innerType
  });
}
var ZodNullable = /* @__PURE__ */ $constructor("ZodNullable", (inst, def) => {
  $ZodNullable.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nullableProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nullable(innerType) {
  return new ZodNullable({
    type: "nullable",
    innerType
  });
}
var ZodDefault = /* @__PURE__ */ $constructor("ZodDefault", (inst, def) => {
  $ZodDefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => defaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeDefault = inst.unwrap;
});
function _default(innerType, defaultValue) {
  return new ZodDefault({
    type: "default",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
    }
  });
}
var ZodPrefault = /* @__PURE__ */ $constructor("ZodPrefault", (inst, def) => {
  $ZodPrefault.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => prefaultProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function prefault(innerType, defaultValue) {
  return new ZodPrefault({
    type: "prefault",
    innerType,
    get defaultValue() {
      return typeof defaultValue === "function" ? defaultValue() : util_exports.shallowClone(defaultValue);
    }
  });
}
var ZodNonOptional = /* @__PURE__ */ $constructor("ZodNonOptional", (inst, def) => {
  $ZodNonOptional.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => nonoptionalProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function nonoptional(innerType, params) {
  return new ZodNonOptional({
    type: "nonoptional",
    innerType,
    ...util_exports.normalizeParams(params)
  });
}
var ZodCatch = /* @__PURE__ */ $constructor("ZodCatch", (inst, def) => {
  $ZodCatch.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => catchProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
  inst.removeCatch = inst.unwrap;
});
function _catch(innerType, catchValue) {
  return new ZodCatch({
    type: "catch",
    innerType,
    catchValue: typeof catchValue === "function" ? catchValue : () => catchValue
  });
}
var ZodPipe = /* @__PURE__ */ $constructor("ZodPipe", (inst, def) => {
  $ZodPipe.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => pipeProcessor(inst, ctx, json, params);
  inst.in = def.in;
  inst.out = def.out;
});
function pipe(in_, out) {
  return new ZodPipe({
    type: "pipe",
    in: in_,
    out
    // ...util.normalizeParams(params),
  });
}
var ZodPreprocess = /* @__PURE__ */ $constructor("ZodPreprocess", (inst, def) => {
  ZodPipe.init(inst, def);
  $ZodPreprocess.init(inst, def);
});
var ZodReadonly = /* @__PURE__ */ $constructor("ZodReadonly", (inst, def) => {
  $ZodReadonly.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => readonlyProcessor(inst, ctx, json, params);
  inst.unwrap = () => inst._zod.def.innerType;
});
function readonly(innerType) {
  return new ZodReadonly({
    type: "readonly",
    innerType
  });
}
var ZodCustom = /* @__PURE__ */ $constructor("ZodCustom", (inst, def) => {
  $ZodCustom.init(inst, def);
  ZodType.init(inst, def);
  inst._zod.processJSONSchema = (ctx, json, params) => customProcessor(inst, ctx, json, params);
});
function custom(fn, _params) {
  return _custom(ZodCustom, fn ?? (() => true), _params);
}
function refine(fn, _params = {}) {
  return _refine(ZodCustom, fn, _params);
}
function superRefine(fn, params) {
  return _superRefine(fn, params);
}
function preprocess(fn, schema) {
  return new ZodPreprocess({
    type: "pipe",
    in: transform(fn),
    out: schema
  });
}

// mcp/node_modules/zod/v4/classic/external.js
config(en_default());

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/types.js
var LATEST_PROTOCOL_VERSION = "2025-11-25";
var SUPPORTED_PROTOCOL_VERSIONS = [LATEST_PROTOCOL_VERSION, "2025-06-18", "2025-03-26", "2024-11-05", "2024-10-07"];
var RELATED_TASK_META_KEY = "io.modelcontextprotocol/related-task";
var JSONRPC_VERSION = "2.0";
var AssertObjectSchema = custom((v) => v !== null && (typeof v === "object" || typeof v === "function"));
var ProgressTokenSchema = union([string2(), number2().int()]);
var CursorSchema = string2();
var TaskCreationParamsSchema = looseObject({
  /**
   * Requested duration in milliseconds to retain task from creation.
   */
  ttl: number2().optional(),
  /**
   * Time in milliseconds to wait between task status requests.
   */
  pollInterval: number2().optional()
});
var TaskMetadataSchema = object2({
  ttl: number2().optional()
});
var RelatedTaskMetadataSchema = object2({
  taskId: string2()
});
var RequestMetaSchema = looseObject({
  /**
   * If specified, the caller is requesting out-of-band progress notifications for this request (as represented by notifications/progress). The value of this parameter is an opaque token that will be attached to any subsequent notifications. The receiver is not obligated to provide these notifications.
   */
  progressToken: ProgressTokenSchema.optional(),
  /**
   * If specified, this request is related to the provided task.
   */
  [RELATED_TASK_META_KEY]: RelatedTaskMetadataSchema.optional()
});
var BaseRequestParamsSchema = object2({
  /**
   * See [General fields: `_meta`](/specification/draft/basic/index#meta) for notes on `_meta` usage.
   */
  _meta: RequestMetaSchema.optional()
});
var TaskAugmentedRequestParamsSchema = BaseRequestParamsSchema.extend({
  /**
   * If specified, the caller is requesting task-augmented execution for this request.
   * The request will return a CreateTaskResult immediately, and the actual result can be
   * retrieved later via tasks/result.
   *
   * Task augmentation is subject to capability negotiation - receivers MUST declare support
   * for task augmentation of specific request types in their capabilities.
   */
  task: TaskMetadataSchema.optional()
});
var isTaskAugmentedRequestParams = (value) => TaskAugmentedRequestParamsSchema.safeParse(value).success;
var RequestSchema = object2({
  method: string2(),
  params: BaseRequestParamsSchema.loose().optional()
});
var NotificationsParamsSchema = object2({
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: RequestMetaSchema.optional()
});
var NotificationSchema = object2({
  method: string2(),
  params: NotificationsParamsSchema.loose().optional()
});
var ResultSchema = looseObject({
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: RequestMetaSchema.optional()
});
var RequestIdSchema = union([string2(), number2().int()]);
var JSONRPCRequestSchema = object2({
  jsonrpc: literal(JSONRPC_VERSION),
  id: RequestIdSchema,
  ...RequestSchema.shape
}).strict();
var isJSONRPCRequest = (value) => JSONRPCRequestSchema.safeParse(value).success;
var JSONRPCNotificationSchema = object2({
  jsonrpc: literal(JSONRPC_VERSION),
  ...NotificationSchema.shape
}).strict();
var isJSONRPCNotification = (value) => JSONRPCNotificationSchema.safeParse(value).success;
var JSONRPCResultResponseSchema = object2({
  jsonrpc: literal(JSONRPC_VERSION),
  id: RequestIdSchema,
  result: ResultSchema
}).strict();
var isJSONRPCResultResponse = (value) => JSONRPCResultResponseSchema.safeParse(value).success;
var ErrorCode;
(function(ErrorCode2) {
  ErrorCode2[ErrorCode2["ConnectionClosed"] = -32e3] = "ConnectionClosed";
  ErrorCode2[ErrorCode2["RequestTimeout"] = -32001] = "RequestTimeout";
  ErrorCode2[ErrorCode2["ParseError"] = -32700] = "ParseError";
  ErrorCode2[ErrorCode2["InvalidRequest"] = -32600] = "InvalidRequest";
  ErrorCode2[ErrorCode2["MethodNotFound"] = -32601] = "MethodNotFound";
  ErrorCode2[ErrorCode2["InvalidParams"] = -32602] = "InvalidParams";
  ErrorCode2[ErrorCode2["InternalError"] = -32603] = "InternalError";
  ErrorCode2[ErrorCode2["UrlElicitationRequired"] = -32042] = "UrlElicitationRequired";
})(ErrorCode || (ErrorCode = {}));
var JSONRPCErrorResponseSchema = object2({
  jsonrpc: literal(JSONRPC_VERSION),
  id: RequestIdSchema.optional(),
  error: object2({
    /**
     * The error type that occurred.
     */
    code: number2().int(),
    /**
     * A short description of the error. The message SHOULD be limited to a concise single sentence.
     */
    message: string2(),
    /**
     * Additional information about the error. The value of this member is defined by the sender (e.g. detailed error information, nested errors etc.).
     */
    data: unknown().optional()
  })
}).strict();
var isJSONRPCErrorResponse = (value) => JSONRPCErrorResponseSchema.safeParse(value).success;
var JSONRPCMessageSchema = union([
  JSONRPCRequestSchema,
  JSONRPCNotificationSchema,
  JSONRPCResultResponseSchema,
  JSONRPCErrorResponseSchema
]);
var JSONRPCResponseSchema = union([JSONRPCResultResponseSchema, JSONRPCErrorResponseSchema]);
var EmptyResultSchema = ResultSchema.strict();
var CancelledNotificationParamsSchema = NotificationsParamsSchema.extend({
  /**
   * The ID of the request to cancel.
   *
   * This MUST correspond to the ID of a request previously issued in the same direction.
   */
  requestId: RequestIdSchema.optional(),
  /**
   * An optional string describing the reason for the cancellation. This MAY be logged or presented to the user.
   */
  reason: string2().optional()
});
var CancelledNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/cancelled"),
  params: CancelledNotificationParamsSchema
});
var IconSchema = object2({
  /**
   * URL or data URI for the icon.
   */
  src: string2(),
  /**
   * Optional MIME type for the icon.
   */
  mimeType: string2().optional(),
  /**
   * Optional array of strings that specify sizes at which the icon can be used.
   * Each string should be in WxH format (e.g., `"48x48"`, `"96x96"`) or `"any"` for scalable formats like SVG.
   *
   * If not provided, the client should assume that the icon can be used at any size.
   */
  sizes: array(string2()).optional(),
  /**
   * Optional specifier for the theme this icon is designed for. `light` indicates
   * the icon is designed to be used with a light background, and `dark` indicates
   * the icon is designed to be used with a dark background.
   *
   * If not provided, the client should assume the icon can be used with any theme.
   */
  theme: _enum(["light", "dark"]).optional()
});
var IconsSchema = object2({
  /**
   * Optional set of sized icons that the client can display in a user interface.
   *
   * Clients that support rendering icons MUST support at least the following MIME types:
   * - `image/png` - PNG images (safe, universal compatibility)
   * - `image/jpeg` (and `image/jpg`) - JPEG images (safe, universal compatibility)
   *
   * Clients that support rendering icons SHOULD also support:
   * - `image/svg+xml` - SVG images (scalable but requires security precautions)
   * - `image/webp` - WebP images (modern, efficient format)
   */
  icons: array(IconSchema).optional()
});
var BaseMetadataSchema = object2({
  /** Intended for programmatic or logical use, but used as a display name in past specs or fallback */
  name: string2(),
  /**
   * Intended for UI and end-user contexts — optimized to be human-readable and easily understood,
   * even by those unfamiliar with domain-specific terminology.
   *
   * If not provided, the name should be used for display (except for Tool,
   * where `annotations.title` should be given precedence over using `name`,
   * if present).
   */
  title: string2().optional()
});
var ImplementationSchema = BaseMetadataSchema.extend({
  ...BaseMetadataSchema.shape,
  ...IconsSchema.shape,
  version: string2(),
  /**
   * An optional URL of the website for this implementation.
   */
  websiteUrl: string2().optional(),
  /**
   * An optional human-readable description of what this implementation does.
   *
   * This can be used by clients or servers to provide context about their purpose
   * and capabilities. For example, a server might describe the types of resources
   * or tools it provides, while a client might describe its intended use case.
   */
  description: string2().optional()
});
var FormElicitationCapabilitySchema = intersection(object2({
  applyDefaults: boolean2().optional()
}), record(string2(), unknown()));
var ElicitationCapabilitySchema = preprocess((value) => {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    if (Object.keys(value).length === 0) {
      return { form: {} };
    }
  }
  return value;
}, intersection(object2({
  form: FormElicitationCapabilitySchema.optional(),
  url: AssertObjectSchema.optional()
}), record(string2(), unknown()).optional()));
var ClientTasksCapabilitySchema = looseObject({
  /**
   * Present if the client supports listing tasks.
   */
  list: AssertObjectSchema.optional(),
  /**
   * Present if the client supports cancelling tasks.
   */
  cancel: AssertObjectSchema.optional(),
  /**
   * Capabilities for task creation on specific request types.
   */
  requests: looseObject({
    /**
     * Task support for sampling requests.
     */
    sampling: looseObject({
      createMessage: AssertObjectSchema.optional()
    }).optional(),
    /**
     * Task support for elicitation requests.
     */
    elicitation: looseObject({
      create: AssertObjectSchema.optional()
    }).optional()
  }).optional()
});
var ServerTasksCapabilitySchema = looseObject({
  /**
   * Present if the server supports listing tasks.
   */
  list: AssertObjectSchema.optional(),
  /**
   * Present if the server supports cancelling tasks.
   */
  cancel: AssertObjectSchema.optional(),
  /**
   * Capabilities for task creation on specific request types.
   */
  requests: looseObject({
    /**
     * Task support for tool requests.
     */
    tools: looseObject({
      call: AssertObjectSchema.optional()
    }).optional()
  }).optional()
});
var ClientCapabilitiesSchema = object2({
  /**
   * Experimental, non-standard capabilities that the client supports.
   */
  experimental: record(string2(), AssertObjectSchema).optional(),
  /**
   * Present if the client supports sampling from an LLM.
   */
  sampling: object2({
    /**
     * Present if the client supports context inclusion via includeContext parameter.
     * If not declared, servers SHOULD only use `includeContext: "none"` (or omit it).
     */
    context: AssertObjectSchema.optional(),
    /**
     * Present if the client supports tool use via tools and toolChoice parameters.
     */
    tools: AssertObjectSchema.optional()
  }).optional(),
  /**
   * Present if the client supports eliciting user input.
   */
  elicitation: ElicitationCapabilitySchema.optional(),
  /**
   * Present if the client supports listing roots.
   */
  roots: object2({
    /**
     * Whether the client supports issuing notifications for changes to the roots list.
     */
    listChanged: boolean2().optional()
  }).optional(),
  /**
   * Present if the client supports task creation.
   */
  tasks: ClientTasksCapabilitySchema.optional(),
  /**
   * Extensions that the client supports. Keys are extension identifiers (vendor-prefix/extension-name).
   */
  extensions: record(string2(), AssertObjectSchema).optional()
});
var InitializeRequestParamsSchema = BaseRequestParamsSchema.extend({
  /**
   * The latest version of the Model Context Protocol that the client supports. The client MAY decide to support older versions as well.
   */
  protocolVersion: string2(),
  capabilities: ClientCapabilitiesSchema,
  clientInfo: ImplementationSchema
});
var InitializeRequestSchema = RequestSchema.extend({
  method: literal("initialize"),
  params: InitializeRequestParamsSchema
});
var ServerCapabilitiesSchema = object2({
  /**
   * Experimental, non-standard capabilities that the server supports.
   */
  experimental: record(string2(), AssertObjectSchema).optional(),
  /**
   * Present if the server supports sending log messages to the client.
   */
  logging: AssertObjectSchema.optional(),
  /**
   * Present if the server supports sending completions to the client.
   */
  completions: AssertObjectSchema.optional(),
  /**
   * Present if the server offers any prompt templates.
   */
  prompts: object2({
    /**
     * Whether this server supports issuing notifications for changes to the prompt list.
     */
    listChanged: boolean2().optional()
  }).optional(),
  /**
   * Present if the server offers any resources to read.
   */
  resources: object2({
    /**
     * Whether this server supports clients subscribing to resource updates.
     */
    subscribe: boolean2().optional(),
    /**
     * Whether this server supports issuing notifications for changes to the resource list.
     */
    listChanged: boolean2().optional()
  }).optional(),
  /**
   * Present if the server offers any tools to call.
   */
  tools: object2({
    /**
     * Whether this server supports issuing notifications for changes to the tool list.
     */
    listChanged: boolean2().optional()
  }).optional(),
  /**
   * Present if the server supports task creation.
   */
  tasks: ServerTasksCapabilitySchema.optional(),
  /**
   * Extensions that the server supports. Keys are extension identifiers (vendor-prefix/extension-name).
   */
  extensions: record(string2(), AssertObjectSchema).optional()
});
var InitializeResultSchema = ResultSchema.extend({
  /**
   * The version of the Model Context Protocol that the server wants to use. This may not match the version that the client requested. If the client cannot support this version, it MUST disconnect.
   */
  protocolVersion: string2(),
  capabilities: ServerCapabilitiesSchema,
  serverInfo: ImplementationSchema,
  /**
   * Instructions describing how to use the server and its features.
   *
   * This can be used by clients to improve the LLM's understanding of available tools, resources, etc. It can be thought of like a "hint" to the model. For example, this information MAY be added to the system prompt.
   */
  instructions: string2().optional()
});
var InitializedNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/initialized"),
  params: NotificationsParamsSchema.optional()
});
var PingRequestSchema = RequestSchema.extend({
  method: literal("ping"),
  params: BaseRequestParamsSchema.optional()
});
var ProgressSchema = object2({
  /**
   * The progress thus far. This should increase every time progress is made, even if the total is unknown.
   */
  progress: number2(),
  /**
   * Total number of items to process (or total progress required), if known.
   */
  total: optional(number2()),
  /**
   * An optional message describing the current progress.
   */
  message: optional(string2())
});
var ProgressNotificationParamsSchema = object2({
  ...NotificationsParamsSchema.shape,
  ...ProgressSchema.shape,
  /**
   * The progress token which was given in the initial request, used to associate this notification with the request that is proceeding.
   */
  progressToken: ProgressTokenSchema
});
var ProgressNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/progress"),
  params: ProgressNotificationParamsSchema
});
var PaginatedRequestParamsSchema = BaseRequestParamsSchema.extend({
  /**
   * An opaque token representing the current pagination position.
   * If provided, the server should return results starting after this cursor.
   */
  cursor: CursorSchema.optional()
});
var PaginatedRequestSchema = RequestSchema.extend({
  params: PaginatedRequestParamsSchema.optional()
});
var PaginatedResultSchema = ResultSchema.extend({
  /**
   * An opaque token representing the pagination position after the last returned result.
   * If present, there may be more results available.
   */
  nextCursor: CursorSchema.optional()
});
var TaskStatusSchema = _enum(["working", "input_required", "completed", "failed", "cancelled"]);
var TaskSchema = object2({
  taskId: string2(),
  status: TaskStatusSchema,
  /**
   * Time in milliseconds to keep task results available after completion.
   * If null, the task has unlimited lifetime until manually cleaned up.
   */
  ttl: union([number2(), _null3()]),
  /**
   * ISO 8601 timestamp when the task was created.
   */
  createdAt: string2(),
  /**
   * ISO 8601 timestamp when the task was last updated.
   */
  lastUpdatedAt: string2(),
  pollInterval: optional(number2()),
  /**
   * Optional diagnostic message for failed tasks or other status information.
   */
  statusMessage: optional(string2())
});
var CreateTaskResultSchema = ResultSchema.extend({
  task: TaskSchema
});
var TaskStatusNotificationParamsSchema = NotificationsParamsSchema.merge(TaskSchema);
var TaskStatusNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/tasks/status"),
  params: TaskStatusNotificationParamsSchema
});
var GetTaskRequestSchema = RequestSchema.extend({
  method: literal("tasks/get"),
  params: BaseRequestParamsSchema.extend({
    taskId: string2()
  })
});
var GetTaskResultSchema = ResultSchema.merge(TaskSchema);
var GetTaskPayloadRequestSchema = RequestSchema.extend({
  method: literal("tasks/result"),
  params: BaseRequestParamsSchema.extend({
    taskId: string2()
  })
});
var GetTaskPayloadResultSchema = ResultSchema.loose();
var ListTasksRequestSchema = PaginatedRequestSchema.extend({
  method: literal("tasks/list")
});
var ListTasksResultSchema = PaginatedResultSchema.extend({
  tasks: array(TaskSchema)
});
var CancelTaskRequestSchema = RequestSchema.extend({
  method: literal("tasks/cancel"),
  params: BaseRequestParamsSchema.extend({
    taskId: string2()
  })
});
var CancelTaskResultSchema = ResultSchema.merge(TaskSchema);
var ResourceContentsSchema = object2({
  /**
   * The URI of this resource.
   */
  uri: string2(),
  /**
   * The MIME type of this resource, if known.
   */
  mimeType: optional(string2()),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var TextResourceContentsSchema = ResourceContentsSchema.extend({
  /**
   * The text of the item. This must only be set if the item can actually be represented as text (not binary data).
   */
  text: string2()
});
var Base64Schema = string2().refine((val) => {
  try {
    atob(val);
    return true;
  } catch {
    return false;
  }
}, { message: "Invalid Base64 string" });
var BlobResourceContentsSchema = ResourceContentsSchema.extend({
  /**
   * A base64-encoded string representing the binary data of the item.
   */
  blob: Base64Schema
});
var RoleSchema = _enum(["user", "assistant"]);
var AnnotationsSchema = object2({
  /**
   * Intended audience(s) for the resource.
   */
  audience: array(RoleSchema).optional(),
  /**
   * Importance hint for the resource, from 0 (least) to 1 (most).
   */
  priority: number2().min(0).max(1).optional(),
  /**
   * ISO 8601 timestamp for the most recent modification.
   */
  lastModified: iso_exports.datetime({ offset: true }).optional()
});
var ResourceSchema = object2({
  ...BaseMetadataSchema.shape,
  ...IconsSchema.shape,
  /**
   * The URI of this resource.
   */
  uri: string2(),
  /**
   * A description of what this resource represents.
   *
   * This can be used by clients to improve the LLM's understanding of available resources. It can be thought of like a "hint" to the model.
   */
  description: optional(string2()),
  /**
   * The MIME type of this resource, if known.
   */
  mimeType: optional(string2()),
  /**
   * The size of the raw resource content, in bytes (i.e., before base64 encoding or any tokenization), if known.
   *
   * This can be used by Hosts to display file sizes and estimate context window usage.
   */
  size: optional(number2()),
  /**
   * Optional annotations for the client.
   */
  annotations: AnnotationsSchema.optional(),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: optional(looseObject({}))
});
var ResourceTemplateSchema = object2({
  ...BaseMetadataSchema.shape,
  ...IconsSchema.shape,
  /**
   * A URI template (according to RFC 6570) that can be used to construct resource URIs.
   */
  uriTemplate: string2(),
  /**
   * A description of what this template is for.
   *
   * This can be used by clients to improve the LLM's understanding of available resources. It can be thought of like a "hint" to the model.
   */
  description: optional(string2()),
  /**
   * The MIME type for all resources that match this template. This should only be included if all resources matching this template have the same type.
   */
  mimeType: optional(string2()),
  /**
   * Optional annotations for the client.
   */
  annotations: AnnotationsSchema.optional(),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: optional(looseObject({}))
});
var ListResourcesRequestSchema = PaginatedRequestSchema.extend({
  method: literal("resources/list")
});
var ListResourcesResultSchema = PaginatedResultSchema.extend({
  resources: array(ResourceSchema)
});
var ListResourceTemplatesRequestSchema = PaginatedRequestSchema.extend({
  method: literal("resources/templates/list")
});
var ListResourceTemplatesResultSchema = PaginatedResultSchema.extend({
  resourceTemplates: array(ResourceTemplateSchema)
});
var ResourceRequestParamsSchema = BaseRequestParamsSchema.extend({
  /**
   * The URI of the resource to read. The URI can use any protocol; it is up to the server how to interpret it.
   *
   * @format uri
   */
  uri: string2()
});
var ReadResourceRequestParamsSchema = ResourceRequestParamsSchema;
var ReadResourceRequestSchema = RequestSchema.extend({
  method: literal("resources/read"),
  params: ReadResourceRequestParamsSchema
});
var ReadResourceResultSchema = ResultSchema.extend({
  contents: array(union([TextResourceContentsSchema, BlobResourceContentsSchema]))
});
var ResourceListChangedNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/resources/list_changed"),
  params: NotificationsParamsSchema.optional()
});
var SubscribeRequestParamsSchema = ResourceRequestParamsSchema;
var SubscribeRequestSchema = RequestSchema.extend({
  method: literal("resources/subscribe"),
  params: SubscribeRequestParamsSchema
});
var UnsubscribeRequestParamsSchema = ResourceRequestParamsSchema;
var UnsubscribeRequestSchema = RequestSchema.extend({
  method: literal("resources/unsubscribe"),
  params: UnsubscribeRequestParamsSchema
});
var ResourceUpdatedNotificationParamsSchema = NotificationsParamsSchema.extend({
  /**
   * The URI of the resource that has been updated. This might be a sub-resource of the one that the client actually subscribed to.
   */
  uri: string2()
});
var ResourceUpdatedNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/resources/updated"),
  params: ResourceUpdatedNotificationParamsSchema
});
var PromptArgumentSchema = object2({
  /**
   * The name of the argument.
   */
  name: string2(),
  /**
   * A human-readable description of the argument.
   */
  description: optional(string2()),
  /**
   * Whether this argument must be provided.
   */
  required: optional(boolean2())
});
var PromptSchema = object2({
  ...BaseMetadataSchema.shape,
  ...IconsSchema.shape,
  /**
   * An optional description of what this prompt provides
   */
  description: optional(string2()),
  /**
   * A list of arguments to use for templating the prompt.
   */
  arguments: optional(array(PromptArgumentSchema)),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: optional(looseObject({}))
});
var ListPromptsRequestSchema = PaginatedRequestSchema.extend({
  method: literal("prompts/list")
});
var ListPromptsResultSchema = PaginatedResultSchema.extend({
  prompts: array(PromptSchema)
});
var GetPromptRequestParamsSchema = BaseRequestParamsSchema.extend({
  /**
   * The name of the prompt or prompt template.
   */
  name: string2(),
  /**
   * Arguments to use for templating the prompt.
   */
  arguments: record(string2(), string2()).optional()
});
var GetPromptRequestSchema = RequestSchema.extend({
  method: literal("prompts/get"),
  params: GetPromptRequestParamsSchema
});
var TextContentSchema = object2({
  type: literal("text"),
  /**
   * The text content of the message.
   */
  text: string2(),
  /**
   * Optional annotations for the client.
   */
  annotations: AnnotationsSchema.optional(),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var ImageContentSchema = object2({
  type: literal("image"),
  /**
   * The base64-encoded image data.
   */
  data: Base64Schema,
  /**
   * The MIME type of the image. Different providers may support different image types.
   */
  mimeType: string2(),
  /**
   * Optional annotations for the client.
   */
  annotations: AnnotationsSchema.optional(),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var AudioContentSchema = object2({
  type: literal("audio"),
  /**
   * The base64-encoded audio data.
   */
  data: Base64Schema,
  /**
   * The MIME type of the audio. Different providers may support different audio types.
   */
  mimeType: string2(),
  /**
   * Optional annotations for the client.
   */
  annotations: AnnotationsSchema.optional(),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var ToolUseContentSchema = object2({
  type: literal("tool_use"),
  /**
   * The name of the tool to invoke.
   * Must match a tool name from the request's tools array.
   */
  name: string2(),
  /**
   * Unique identifier for this tool call.
   * Used to correlate with ToolResultContent in subsequent messages.
   */
  id: string2(),
  /**
   * Arguments to pass to the tool.
   * Must conform to the tool's inputSchema.
   */
  input: record(string2(), unknown()),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var EmbeddedResourceSchema = object2({
  type: literal("resource"),
  resource: union([TextResourceContentsSchema, BlobResourceContentsSchema]),
  /**
   * Optional annotations for the client.
   */
  annotations: AnnotationsSchema.optional(),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var ResourceLinkSchema = ResourceSchema.extend({
  type: literal("resource_link")
});
var ContentBlockSchema = union([
  TextContentSchema,
  ImageContentSchema,
  AudioContentSchema,
  ResourceLinkSchema,
  EmbeddedResourceSchema
]);
var PromptMessageSchema = object2({
  role: RoleSchema,
  content: ContentBlockSchema
});
var GetPromptResultSchema = ResultSchema.extend({
  /**
   * An optional description for the prompt.
   */
  description: string2().optional(),
  messages: array(PromptMessageSchema)
});
var PromptListChangedNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/prompts/list_changed"),
  params: NotificationsParamsSchema.optional()
});
var ToolAnnotationsSchema = object2({
  /**
   * A human-readable title for the tool.
   */
  title: string2().optional(),
  /**
   * If true, the tool does not modify its environment.
   *
   * Default: false
   */
  readOnlyHint: boolean2().optional(),
  /**
   * If true, the tool may perform destructive updates to its environment.
   * If false, the tool performs only additive updates.
   *
   * (This property is meaningful only when `readOnlyHint == false`)
   *
   * Default: true
   */
  destructiveHint: boolean2().optional(),
  /**
   * If true, calling the tool repeatedly with the same arguments
   * will have no additional effect on the its environment.
   *
   * (This property is meaningful only when `readOnlyHint == false`)
   *
   * Default: false
   */
  idempotentHint: boolean2().optional(),
  /**
   * If true, this tool may interact with an "open world" of external
   * entities. If false, the tool's domain of interaction is closed.
   * For example, the world of a web search tool is open, whereas that
   * of a memory tool is not.
   *
   * Default: true
   */
  openWorldHint: boolean2().optional()
});
var ToolExecutionSchema = object2({
  /**
   * Indicates the tool's preference for task-augmented execution.
   * - "required": Clients MUST invoke the tool as a task
   * - "optional": Clients MAY invoke the tool as a task or normal request
   * - "forbidden": Clients MUST NOT attempt to invoke the tool as a task
   *
   * If not present, defaults to "forbidden".
   */
  taskSupport: _enum(["required", "optional", "forbidden"]).optional()
});
var ToolSchema = object2({
  ...BaseMetadataSchema.shape,
  ...IconsSchema.shape,
  /**
   * A human-readable description of the tool.
   */
  description: string2().optional(),
  /**
   * A JSON Schema 2020-12 object defining the expected parameters for the tool.
   * Must have type: 'object' at the root level per MCP spec.
   */
  inputSchema: object2({
    type: literal("object"),
    properties: record(string2(), AssertObjectSchema).optional(),
    required: array(string2()).optional()
  }).catchall(unknown()),
  /**
   * An optional JSON Schema 2020-12 object defining the structure of the tool's output
   * returned in the structuredContent field of a CallToolResult.
   * Must have type: 'object' at the root level per MCP spec.
   */
  outputSchema: object2({
    type: literal("object"),
    properties: record(string2(), AssertObjectSchema).optional(),
    required: array(string2()).optional()
  }).catchall(unknown()).optional(),
  /**
   * Optional additional tool information.
   */
  annotations: ToolAnnotationsSchema.optional(),
  /**
   * Execution-related properties for this tool.
   */
  execution: ToolExecutionSchema.optional(),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var ListToolsRequestSchema = PaginatedRequestSchema.extend({
  method: literal("tools/list")
});
var ListToolsResultSchema = PaginatedResultSchema.extend({
  tools: array(ToolSchema)
});
var CallToolResultSchema = ResultSchema.extend({
  /**
   * A list of content objects that represent the result of the tool call.
   *
   * If the Tool does not define an outputSchema, this field MUST be present in the result.
   * For backwards compatibility, this field is always present, but it may be empty.
   */
  content: array(ContentBlockSchema).default([]),
  /**
   * An object containing structured tool output.
   *
   * If the Tool defines an outputSchema, this field MUST be present in the result, and contain a JSON object that matches the schema.
   */
  structuredContent: record(string2(), unknown()).optional(),
  /**
   * Whether the tool call ended in an error.
   *
   * If not set, this is assumed to be false (the call was successful).
   *
   * Any errors that originate from the tool SHOULD be reported inside the result
   * object, with `isError` set to true, _not_ as an MCP protocol-level error
   * response. Otherwise, the LLM would not be able to see that an error occurred
   * and self-correct.
   *
   * However, any errors in _finding_ the tool, an error indicating that the
   * server does not support tool calls, or any other exceptional conditions,
   * should be reported as an MCP error response.
   */
  isError: boolean2().optional()
});
var CompatibilityCallToolResultSchema = CallToolResultSchema.or(ResultSchema.extend({
  toolResult: unknown()
}));
var CallToolRequestParamsSchema = TaskAugmentedRequestParamsSchema.extend({
  /**
   * The name of the tool to call.
   */
  name: string2(),
  /**
   * Arguments to pass to the tool.
   */
  arguments: record(string2(), unknown()).optional()
});
var CallToolRequestSchema = RequestSchema.extend({
  method: literal("tools/call"),
  params: CallToolRequestParamsSchema
});
var ToolListChangedNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/tools/list_changed"),
  params: NotificationsParamsSchema.optional()
});
var ListChangedOptionsBaseSchema = object2({
  /**
   * If true, the list will be refreshed automatically when a list changed notification is received.
   * The callback will be called with the updated list.
   *
   * If false, the callback will be called with null items, allowing manual refresh.
   *
   * @default true
   */
  autoRefresh: boolean2().default(true),
  /**
   * Debounce time in milliseconds for list changed notification processing.
   *
   * Multiple notifications received within this timeframe will only trigger one refresh.
   * Set to 0 to disable debouncing.
   *
   * @default 300
   */
  debounceMs: number2().int().nonnegative().default(300)
});
var LoggingLevelSchema = _enum(["debug", "info", "notice", "warning", "error", "critical", "alert", "emergency"]);
var SetLevelRequestParamsSchema = BaseRequestParamsSchema.extend({
  /**
   * The level of logging that the client wants to receive from the server. The server should send all logs at this level and higher (i.e., more severe) to the client as notifications/logging/message.
   */
  level: LoggingLevelSchema
});
var SetLevelRequestSchema = RequestSchema.extend({
  method: literal("logging/setLevel"),
  params: SetLevelRequestParamsSchema
});
var LoggingMessageNotificationParamsSchema = NotificationsParamsSchema.extend({
  /**
   * The severity of this log message.
   */
  level: LoggingLevelSchema,
  /**
   * An optional name of the logger issuing this message.
   */
  logger: string2().optional(),
  /**
   * The data to be logged, such as a string message or an object. Any JSON serializable type is allowed here.
   */
  data: unknown()
});
var LoggingMessageNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/message"),
  params: LoggingMessageNotificationParamsSchema
});
var ModelHintSchema = object2({
  /**
   * A hint for a model name.
   */
  name: string2().optional()
});
var ModelPreferencesSchema = object2({
  /**
   * Optional hints to use for model selection.
   */
  hints: array(ModelHintSchema).optional(),
  /**
   * How much to prioritize cost when selecting a model.
   */
  costPriority: number2().min(0).max(1).optional(),
  /**
   * How much to prioritize sampling speed (latency) when selecting a model.
   */
  speedPriority: number2().min(0).max(1).optional(),
  /**
   * How much to prioritize intelligence and capabilities when selecting a model.
   */
  intelligencePriority: number2().min(0).max(1).optional()
});
var ToolChoiceSchema = object2({
  /**
   * Controls when tools are used:
   * - "auto": Model decides whether to use tools (default)
   * - "required": Model MUST use at least one tool before completing
   * - "none": Model MUST NOT use any tools
   */
  mode: _enum(["auto", "required", "none"]).optional()
});
var ToolResultContentSchema = object2({
  type: literal("tool_result"),
  toolUseId: string2().describe("The unique identifier for the corresponding tool call."),
  content: array(ContentBlockSchema).default([]),
  structuredContent: object2({}).loose().optional(),
  isError: boolean2().optional(),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var SamplingContentSchema = discriminatedUnion("type", [TextContentSchema, ImageContentSchema, AudioContentSchema]);
var SamplingMessageContentBlockSchema = discriminatedUnion("type", [
  TextContentSchema,
  ImageContentSchema,
  AudioContentSchema,
  ToolUseContentSchema,
  ToolResultContentSchema
]);
var SamplingMessageSchema = object2({
  role: RoleSchema,
  content: union([SamplingMessageContentBlockSchema, array(SamplingMessageContentBlockSchema)]),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var CreateMessageRequestParamsSchema = TaskAugmentedRequestParamsSchema.extend({
  messages: array(SamplingMessageSchema),
  /**
   * The server's preferences for which model to select. The client MAY modify or omit this request.
   */
  modelPreferences: ModelPreferencesSchema.optional(),
  /**
   * An optional system prompt the server wants to use for sampling. The client MAY modify or omit this prompt.
   */
  systemPrompt: string2().optional(),
  /**
   * A request to include context from one or more MCP servers (including the caller), to be attached to the prompt.
   * The client MAY ignore this request.
   *
   * Default is "none". Values "thisServer" and "allServers" are soft-deprecated. Servers SHOULD only use these values if the client
   * declares ClientCapabilities.sampling.context. These values may be removed in future spec releases.
   */
  includeContext: _enum(["none", "thisServer", "allServers"]).optional(),
  temperature: number2().optional(),
  /**
   * The requested maximum number of tokens to sample (to prevent runaway completions).
   *
   * The client MAY choose to sample fewer tokens than the requested maximum.
   */
  maxTokens: number2().int(),
  stopSequences: array(string2()).optional(),
  /**
   * Optional metadata to pass through to the LLM provider. The format of this metadata is provider-specific.
   */
  metadata: AssertObjectSchema.optional(),
  /**
   * Tools that the model may use during generation.
   * The client MUST return an error if this field is provided but ClientCapabilities.sampling.tools is not declared.
   */
  tools: array(ToolSchema).optional(),
  /**
   * Controls how the model uses tools.
   * The client MUST return an error if this field is provided but ClientCapabilities.sampling.tools is not declared.
   * Default is `{ mode: "auto" }`.
   */
  toolChoice: ToolChoiceSchema.optional()
});
var CreateMessageRequestSchema = RequestSchema.extend({
  method: literal("sampling/createMessage"),
  params: CreateMessageRequestParamsSchema
});
var CreateMessageResultSchema = ResultSchema.extend({
  /**
   * The name of the model that generated the message.
   */
  model: string2(),
  /**
   * The reason why sampling stopped, if known.
   *
   * Standard values:
   * - "endTurn": Natural end of the assistant's turn
   * - "stopSequence": A stop sequence was encountered
   * - "maxTokens": Maximum token limit was reached
   *
   * This field is an open string to allow for provider-specific stop reasons.
   */
  stopReason: optional(_enum(["endTurn", "stopSequence", "maxTokens"]).or(string2())),
  role: RoleSchema,
  /**
   * Response content. Single content block (text, image, or audio).
   */
  content: SamplingContentSchema
});
var CreateMessageResultWithToolsSchema = ResultSchema.extend({
  /**
   * The name of the model that generated the message.
   */
  model: string2(),
  /**
   * The reason why sampling stopped, if known.
   *
   * Standard values:
   * - "endTurn": Natural end of the assistant's turn
   * - "stopSequence": A stop sequence was encountered
   * - "maxTokens": Maximum token limit was reached
   * - "toolUse": The model wants to use one or more tools
   *
   * This field is an open string to allow for provider-specific stop reasons.
   */
  stopReason: optional(_enum(["endTurn", "stopSequence", "maxTokens", "toolUse"]).or(string2())),
  role: RoleSchema,
  /**
   * Response content. May be a single block or array. May include ToolUseContent if stopReason is "toolUse".
   */
  content: union([SamplingMessageContentBlockSchema, array(SamplingMessageContentBlockSchema)])
});
var BooleanSchemaSchema = object2({
  type: literal("boolean"),
  title: string2().optional(),
  description: string2().optional(),
  default: boolean2().optional()
});
var StringSchemaSchema = object2({
  type: literal("string"),
  title: string2().optional(),
  description: string2().optional(),
  minLength: number2().optional(),
  maxLength: number2().optional(),
  format: _enum(["email", "uri", "date", "date-time"]).optional(),
  default: string2().optional()
});
var NumberSchemaSchema = object2({
  type: _enum(["number", "integer"]),
  title: string2().optional(),
  description: string2().optional(),
  minimum: number2().optional(),
  maximum: number2().optional(),
  default: number2().optional()
});
var UntitledSingleSelectEnumSchemaSchema = object2({
  type: literal("string"),
  title: string2().optional(),
  description: string2().optional(),
  enum: array(string2()),
  default: string2().optional()
});
var TitledSingleSelectEnumSchemaSchema = object2({
  type: literal("string"),
  title: string2().optional(),
  description: string2().optional(),
  oneOf: array(object2({
    const: string2(),
    title: string2()
  })),
  default: string2().optional()
});
var LegacyTitledEnumSchemaSchema = object2({
  type: literal("string"),
  title: string2().optional(),
  description: string2().optional(),
  enum: array(string2()),
  enumNames: array(string2()).optional(),
  default: string2().optional()
});
var SingleSelectEnumSchemaSchema = union([UntitledSingleSelectEnumSchemaSchema, TitledSingleSelectEnumSchemaSchema]);
var UntitledMultiSelectEnumSchemaSchema = object2({
  type: literal("array"),
  title: string2().optional(),
  description: string2().optional(),
  minItems: number2().optional(),
  maxItems: number2().optional(),
  items: object2({
    type: literal("string"),
    enum: array(string2())
  }),
  default: array(string2()).optional()
});
var TitledMultiSelectEnumSchemaSchema = object2({
  type: literal("array"),
  title: string2().optional(),
  description: string2().optional(),
  minItems: number2().optional(),
  maxItems: number2().optional(),
  items: object2({
    anyOf: array(object2({
      const: string2(),
      title: string2()
    }))
  }),
  default: array(string2()).optional()
});
var MultiSelectEnumSchemaSchema = union([UntitledMultiSelectEnumSchemaSchema, TitledMultiSelectEnumSchemaSchema]);
var EnumSchemaSchema = union([LegacyTitledEnumSchemaSchema, SingleSelectEnumSchemaSchema, MultiSelectEnumSchemaSchema]);
var PrimitiveSchemaDefinitionSchema = union([EnumSchemaSchema, BooleanSchemaSchema, StringSchemaSchema, NumberSchemaSchema]);
var ElicitRequestFormParamsSchema = TaskAugmentedRequestParamsSchema.extend({
  /**
   * The elicitation mode.
   *
   * Optional for backward compatibility. Clients MUST treat missing mode as "form".
   */
  mode: literal("form").optional(),
  /**
   * The message to present to the user describing what information is being requested.
   */
  message: string2(),
  /**
   * A restricted subset of JSON Schema.
   * Only top-level properties are allowed, without nesting.
   */
  requestedSchema: object2({
    type: literal("object"),
    properties: record(string2(), PrimitiveSchemaDefinitionSchema),
    required: array(string2()).optional()
  })
});
var ElicitRequestURLParamsSchema = TaskAugmentedRequestParamsSchema.extend({
  /**
   * The elicitation mode.
   */
  mode: literal("url"),
  /**
   * The message to present to the user explaining why the interaction is needed.
   */
  message: string2(),
  /**
   * The ID of the elicitation, which must be unique within the context of the server.
   * The client MUST treat this ID as an opaque value.
   */
  elicitationId: string2(),
  /**
   * The URL that the user should navigate to.
   */
  url: string2().url()
});
var ElicitRequestParamsSchema = union([ElicitRequestFormParamsSchema, ElicitRequestURLParamsSchema]);
var ElicitRequestSchema = RequestSchema.extend({
  method: literal("elicitation/create"),
  params: ElicitRequestParamsSchema
});
var ElicitationCompleteNotificationParamsSchema = NotificationsParamsSchema.extend({
  /**
   * The ID of the elicitation that completed.
   */
  elicitationId: string2()
});
var ElicitationCompleteNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/elicitation/complete"),
  params: ElicitationCompleteNotificationParamsSchema
});
var ElicitResultSchema = ResultSchema.extend({
  /**
   * The user action in response to the elicitation.
   * - "accept": User submitted the form/confirmed the action
   * - "decline": User explicitly decline the action
   * - "cancel": User dismissed without making an explicit choice
   */
  action: _enum(["accept", "decline", "cancel"]),
  /**
   * The submitted form data, only present when action is "accept".
   * Contains values matching the requested schema.
   * Per MCP spec, content is "typically omitted" for decline/cancel actions.
   * We normalize null to undefined for leniency while maintaining type compatibility.
   */
  content: preprocess((val) => val === null ? void 0 : val, record(string2(), union([string2(), number2(), boolean2(), array(string2())])).optional())
});
var ResourceTemplateReferenceSchema = object2({
  type: literal("ref/resource"),
  /**
   * The URI or URI template of the resource.
   */
  uri: string2()
});
var PromptReferenceSchema = object2({
  type: literal("ref/prompt"),
  /**
   * The name of the prompt or prompt template
   */
  name: string2()
});
var CompleteRequestParamsSchema = BaseRequestParamsSchema.extend({
  ref: union([PromptReferenceSchema, ResourceTemplateReferenceSchema]),
  /**
   * The argument's information
   */
  argument: object2({
    /**
     * The name of the argument
     */
    name: string2(),
    /**
     * The value of the argument to use for completion matching.
     */
    value: string2()
  }),
  context: object2({
    /**
     * Previously-resolved variables in a URI template or prompt.
     */
    arguments: record(string2(), string2()).optional()
  }).optional()
});
var CompleteRequestSchema = RequestSchema.extend({
  method: literal("completion/complete"),
  params: CompleteRequestParamsSchema
});
var CompleteResultSchema = ResultSchema.extend({
  completion: looseObject({
    /**
     * An array of completion values. Must not exceed 100 items.
     */
    values: array(string2()).max(100),
    /**
     * The total number of completion options available. This can exceed the number of values actually sent in the response.
     */
    total: optional(number2().int()),
    /**
     * Indicates whether there are additional completion options beyond those provided in the current response, even if the exact total is unknown.
     */
    hasMore: optional(boolean2())
  })
});
var RootSchema = object2({
  /**
   * The URI identifying the root. This *must* start with file:// for now.
   */
  uri: string2().startsWith("file://"),
  /**
   * An optional name for the root.
   */
  name: string2().optional(),
  /**
   * See [MCP specification](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/47339c03c143bb4ec01a26e721a1b8fe66634ebe/docs/specification/draft/basic/index.mdx#general-fields)
   * for notes on _meta usage.
   */
  _meta: record(string2(), unknown()).optional()
});
var ListRootsRequestSchema = RequestSchema.extend({
  method: literal("roots/list"),
  params: BaseRequestParamsSchema.optional()
});
var ListRootsResultSchema = ResultSchema.extend({
  roots: array(RootSchema)
});
var RootsListChangedNotificationSchema = NotificationSchema.extend({
  method: literal("notifications/roots/list_changed"),
  params: NotificationsParamsSchema.optional()
});
var ClientRequestSchema = union([
  PingRequestSchema,
  InitializeRequestSchema,
  CompleteRequestSchema,
  SetLevelRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ReadResourceRequestSchema,
  SubscribeRequestSchema,
  UnsubscribeRequestSchema,
  CallToolRequestSchema,
  ListToolsRequestSchema,
  GetTaskRequestSchema,
  GetTaskPayloadRequestSchema,
  ListTasksRequestSchema,
  CancelTaskRequestSchema
]);
var ClientNotificationSchema = union([
  CancelledNotificationSchema,
  ProgressNotificationSchema,
  InitializedNotificationSchema,
  RootsListChangedNotificationSchema,
  TaskStatusNotificationSchema
]);
var ClientResultSchema = union([
  EmptyResultSchema,
  CreateMessageResultSchema,
  CreateMessageResultWithToolsSchema,
  ElicitResultSchema,
  ListRootsResultSchema,
  GetTaskResultSchema,
  ListTasksResultSchema,
  CreateTaskResultSchema
]);
var ServerRequestSchema = union([
  PingRequestSchema,
  CreateMessageRequestSchema,
  ElicitRequestSchema,
  ListRootsRequestSchema,
  GetTaskRequestSchema,
  GetTaskPayloadRequestSchema,
  ListTasksRequestSchema,
  CancelTaskRequestSchema
]);
var ServerNotificationSchema = union([
  CancelledNotificationSchema,
  ProgressNotificationSchema,
  LoggingMessageNotificationSchema,
  ResourceUpdatedNotificationSchema,
  ResourceListChangedNotificationSchema,
  ToolListChangedNotificationSchema,
  PromptListChangedNotificationSchema,
  TaskStatusNotificationSchema,
  ElicitationCompleteNotificationSchema
]);
var ServerResultSchema = union([
  EmptyResultSchema,
  InitializeResultSchema,
  CompleteResultSchema,
  GetPromptResultSchema,
  ListPromptsResultSchema,
  ListResourcesResultSchema,
  ListResourceTemplatesResultSchema,
  ReadResourceResultSchema,
  CallToolResultSchema,
  ListToolsResultSchema,
  GetTaskResultSchema,
  ListTasksResultSchema,
  CreateTaskResultSchema
]);
var McpError = class _McpError extends Error {
  constructor(code, message, data) {
    super(`MCP error ${code}: ${message}`);
    this.code = code;
    this.data = data;
    this.name = "McpError";
  }
  /**
   * Factory method to create the appropriate error type based on the error code and data
   */
  static fromError(code, message, data) {
    if (code === ErrorCode.UrlElicitationRequired && data) {
      const errorData = data;
      if (errorData.elicitations) {
        return new UrlElicitationRequiredError(errorData.elicitations, message);
      }
    }
    return new _McpError(code, message, data);
  }
};
var UrlElicitationRequiredError = class extends McpError {
  constructor(elicitations, message = `URL elicitation${elicitations.length > 1 ? "s" : ""} required`) {
    super(ErrorCode.UrlElicitationRequired, message, {
      elicitations
    });
  }
  get elicitations() {
    return this.data?.elicitations ?? [];
  }
};

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/experimental/tasks/interfaces.js
function isTerminal(status) {
  return status === "completed" || status === "failed" || status === "cancelled";
}

// mcp/node_modules/zod-to-json-schema/dist/esm/Options.js
var ignoreOverride = Symbol("Let zodToJsonSchema decide on which parser to use");

// mcp/node_modules/zod-to-json-schema/dist/esm/parsers/string.js
var ALPHA_NUMERIC = new Set("ABCDEFGHIJKLMNOPQRSTUVXYZabcdefghijklmnopqrstuvxyz0123456789");

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/server/zod-json-schema-compat.js
function getMethodLiteral(schema) {
  const shape = getObjectShape(schema);
  const methodSchema = shape?.method;
  if (!methodSchema) {
    throw new Error("Schema is missing a method literal");
  }
  const value = getLiteralValue(methodSchema);
  if (typeof value !== "string") {
    throw new Error("Schema method literal must be a string");
  }
  return value;
}
function parseWithCompat(schema, data) {
  const result = safeParse2(schema, data);
  if (!result.success) {
    throw result.error;
  }
  return result.data;
}

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/shared/protocol.js
var DEFAULT_REQUEST_TIMEOUT_MSEC = 6e4;
var Protocol = class {
  constructor(_options) {
    this._options = _options;
    this._requestMessageId = 0;
    this._requestHandlers = /* @__PURE__ */ new Map();
    this._requestHandlerAbortControllers = /* @__PURE__ */ new Map();
    this._notificationHandlers = /* @__PURE__ */ new Map();
    this._responseHandlers = /* @__PURE__ */ new Map();
    this._progressHandlers = /* @__PURE__ */ new Map();
    this._timeoutInfo = /* @__PURE__ */ new Map();
    this._pendingDebouncedNotifications = /* @__PURE__ */ new Set();
    this._taskProgressTokens = /* @__PURE__ */ new Map();
    this._requestResolvers = /* @__PURE__ */ new Map();
    this.setNotificationHandler(CancelledNotificationSchema, (notification) => {
      this._oncancel(notification);
    });
    this.setNotificationHandler(ProgressNotificationSchema, (notification) => {
      this._onprogress(notification);
    });
    this.setRequestHandler(
      PingRequestSchema,
      // Automatic pong by default.
      (_request) => ({})
    );
    this._taskStore = _options?.taskStore;
    this._taskMessageQueue = _options?.taskMessageQueue;
    if (this._taskStore) {
      this.setRequestHandler(GetTaskRequestSchema, async (request, extra) => {
        const task = await this._taskStore.getTask(request.params.taskId, extra.sessionId);
        if (!task) {
          throw new McpError(ErrorCode.InvalidParams, "Failed to retrieve task: Task not found");
        }
        return {
          ...task
        };
      });
      this.setRequestHandler(GetTaskPayloadRequestSchema, async (request, extra) => {
        const handleTaskResult = async () => {
          const taskId = request.params.taskId;
          if (this._taskMessageQueue) {
            let queuedMessage;
            while (queuedMessage = await this._taskMessageQueue.dequeue(taskId, extra.sessionId)) {
              if (queuedMessage.type === "response" || queuedMessage.type === "error") {
                const message = queuedMessage.message;
                const requestId = message.id;
                const resolver = this._requestResolvers.get(requestId);
                if (resolver) {
                  this._requestResolvers.delete(requestId);
                  if (queuedMessage.type === "response") {
                    resolver(message);
                  } else {
                    const errorMessage = message;
                    const error2 = new McpError(errorMessage.error.code, errorMessage.error.message, errorMessage.error.data);
                    resolver(error2);
                  }
                } else {
                  const messageType = queuedMessage.type === "response" ? "Response" : "Error";
                  this._onerror(new Error(`${messageType} handler missing for request ${requestId}`));
                }
                continue;
              }
              await this._transport?.send(queuedMessage.message, { relatedRequestId: extra.requestId });
            }
          }
          const task = await this._taskStore.getTask(taskId, extra.sessionId);
          if (!task) {
            throw new McpError(ErrorCode.InvalidParams, `Task not found: ${taskId}`);
          }
          if (!isTerminal(task.status)) {
            await this._waitForTaskUpdate(taskId, extra.signal);
            return await handleTaskResult();
          }
          if (isTerminal(task.status)) {
            const result = await this._taskStore.getTaskResult(taskId, extra.sessionId);
            this._clearTaskQueue(taskId);
            return {
              ...result,
              _meta: {
                ...result._meta,
                [RELATED_TASK_META_KEY]: {
                  taskId
                }
              }
            };
          }
          return await handleTaskResult();
        };
        return await handleTaskResult();
      });
      this.setRequestHandler(ListTasksRequestSchema, async (request, extra) => {
        try {
          const { tasks, nextCursor } = await this._taskStore.listTasks(request.params?.cursor, extra.sessionId);
          return {
            tasks,
            nextCursor,
            _meta: {}
          };
        } catch (error2) {
          throw new McpError(ErrorCode.InvalidParams, `Failed to list tasks: ${error2 instanceof Error ? error2.message : String(error2)}`);
        }
      });
      this.setRequestHandler(CancelTaskRequestSchema, async (request, extra) => {
        try {
          const task = await this._taskStore.getTask(request.params.taskId, extra.sessionId);
          if (!task) {
            throw new McpError(ErrorCode.InvalidParams, `Task not found: ${request.params.taskId}`);
          }
          if (isTerminal(task.status)) {
            throw new McpError(ErrorCode.InvalidParams, `Cannot cancel task in terminal status: ${task.status}`);
          }
          await this._taskStore.updateTaskStatus(request.params.taskId, "cancelled", "Client cancelled task execution.", extra.sessionId);
          this._clearTaskQueue(request.params.taskId);
          const cancelledTask = await this._taskStore.getTask(request.params.taskId, extra.sessionId);
          if (!cancelledTask) {
            throw new McpError(ErrorCode.InvalidParams, `Task not found after cancellation: ${request.params.taskId}`);
          }
          return {
            _meta: {},
            ...cancelledTask
          };
        } catch (error2) {
          if (error2 instanceof McpError) {
            throw error2;
          }
          throw new McpError(ErrorCode.InvalidRequest, `Failed to cancel task: ${error2 instanceof Error ? error2.message : String(error2)}`);
        }
      });
    }
  }
  async _oncancel(notification) {
    if (!notification.params.requestId) {
      return;
    }
    const controller = this._requestHandlerAbortControllers.get(notification.params.requestId);
    controller?.abort(notification.params.reason);
  }
  _setupTimeout(messageId, timeout, maxTotalTimeout, onTimeout, resetTimeoutOnProgress = false) {
    this._timeoutInfo.set(messageId, {
      timeoutId: setTimeout(onTimeout, timeout),
      startTime: Date.now(),
      timeout,
      maxTotalTimeout,
      resetTimeoutOnProgress,
      onTimeout
    });
  }
  _resetTimeout(messageId) {
    const info = this._timeoutInfo.get(messageId);
    if (!info)
      return false;
    const totalElapsed = Date.now() - info.startTime;
    if (info.maxTotalTimeout && totalElapsed >= info.maxTotalTimeout) {
      this._timeoutInfo.delete(messageId);
      throw McpError.fromError(ErrorCode.RequestTimeout, "Maximum total timeout exceeded", {
        maxTotalTimeout: info.maxTotalTimeout,
        totalElapsed
      });
    }
    clearTimeout(info.timeoutId);
    info.timeoutId = setTimeout(info.onTimeout, info.timeout);
    return true;
  }
  _cleanupTimeout(messageId) {
    const info = this._timeoutInfo.get(messageId);
    if (info) {
      clearTimeout(info.timeoutId);
      this._timeoutInfo.delete(messageId);
    }
  }
  /**
   * Attaches to the given transport, starts it, and starts listening for messages.
   *
   * The Protocol object assumes ownership of the Transport, replacing any callbacks that have already been set, and expects that it is the only user of the Transport instance going forward.
   */
  async connect(transport) {
    if (this._transport) {
      throw new Error("Already connected to a transport. Call close() before connecting to a new transport, or use a separate Protocol instance per connection.");
    }
    this._transport = transport;
    const _onclose = this.transport?.onclose;
    this._transport.onclose = () => {
      _onclose?.();
      this._onclose();
    };
    const _onerror = this.transport?.onerror;
    this._transport.onerror = (error2) => {
      _onerror?.(error2);
      this._onerror(error2);
    };
    const _onmessage = this._transport?.onmessage;
    this._transport.onmessage = (message, extra) => {
      _onmessage?.(message, extra);
      if (isJSONRPCResultResponse(message) || isJSONRPCErrorResponse(message)) {
        this._onresponse(message);
      } else if (isJSONRPCRequest(message)) {
        this._onrequest(message, extra);
      } else if (isJSONRPCNotification(message)) {
        this._onnotification(message);
      } else {
        this._onerror(new Error(`Unknown message type: ${JSON.stringify(message)}`));
      }
    };
    await this._transport.start();
  }
  _onclose() {
    const responseHandlers = this._responseHandlers;
    this._responseHandlers = /* @__PURE__ */ new Map();
    this._progressHandlers.clear();
    this._taskProgressTokens.clear();
    this._pendingDebouncedNotifications.clear();
    for (const info of this._timeoutInfo.values()) {
      clearTimeout(info.timeoutId);
    }
    this._timeoutInfo.clear();
    for (const controller of this._requestHandlerAbortControllers.values()) {
      controller.abort();
    }
    this._requestHandlerAbortControllers.clear();
    const error2 = McpError.fromError(ErrorCode.ConnectionClosed, "Connection closed");
    this._transport = void 0;
    this.onclose?.();
    for (const handler of responseHandlers.values()) {
      handler(error2);
    }
  }
  _onerror(error2) {
    this.onerror?.(error2);
  }
  _onnotification(notification) {
    const handler = this._notificationHandlers.get(notification.method) ?? this.fallbackNotificationHandler;
    if (handler === void 0) {
      return;
    }
    Promise.resolve().then(() => handler(notification)).catch((error2) => this._onerror(new Error(`Uncaught error in notification handler: ${error2}`)));
  }
  _onrequest(request, extra) {
    const handler = this._requestHandlers.get(request.method) ?? this.fallbackRequestHandler;
    const capturedTransport = this._transport;
    const relatedTaskId = request.params?._meta?.[RELATED_TASK_META_KEY]?.taskId;
    if (handler === void 0) {
      const errorResponse = {
        jsonrpc: "2.0",
        id: request.id,
        error: {
          code: ErrorCode.MethodNotFound,
          message: "Method not found"
        }
      };
      if (relatedTaskId && this._taskMessageQueue) {
        this._enqueueTaskMessage(relatedTaskId, {
          type: "error",
          message: errorResponse,
          timestamp: Date.now()
        }, capturedTransport?.sessionId).catch((error2) => this._onerror(new Error(`Failed to enqueue error response: ${error2}`)));
      } else {
        capturedTransport?.send(errorResponse).catch((error2) => this._onerror(new Error(`Failed to send an error response: ${error2}`)));
      }
      return;
    }
    const abortController = new AbortController();
    this._requestHandlerAbortControllers.set(request.id, abortController);
    const taskCreationParams = isTaskAugmentedRequestParams(request.params) ? request.params.task : void 0;
    const taskStore = this._taskStore ? this.requestTaskStore(request, capturedTransport?.sessionId) : void 0;
    const fullExtra = {
      signal: abortController.signal,
      sessionId: capturedTransport?.sessionId,
      _meta: request.params?._meta,
      sendNotification: async (notification) => {
        if (abortController.signal.aborted)
          return;
        const notificationOptions = { relatedRequestId: request.id };
        if (relatedTaskId) {
          notificationOptions.relatedTask = { taskId: relatedTaskId };
        }
        await this.notification(notification, notificationOptions);
      },
      sendRequest: async (r, resultSchema, options) => {
        if (abortController.signal.aborted) {
          throw new McpError(ErrorCode.ConnectionClosed, "Request was cancelled");
        }
        const requestOptions = { ...options, relatedRequestId: request.id };
        if (relatedTaskId && !requestOptions.relatedTask) {
          requestOptions.relatedTask = { taskId: relatedTaskId };
        }
        const effectiveTaskId = requestOptions.relatedTask?.taskId ?? relatedTaskId;
        if (effectiveTaskId && taskStore) {
          await taskStore.updateTaskStatus(effectiveTaskId, "input_required");
        }
        return await this.request(r, resultSchema, requestOptions);
      },
      authInfo: extra?.authInfo,
      requestId: request.id,
      requestInfo: extra?.requestInfo,
      taskId: relatedTaskId,
      taskStore,
      taskRequestedTtl: taskCreationParams?.ttl,
      closeSSEStream: extra?.closeSSEStream,
      closeStandaloneSSEStream: extra?.closeStandaloneSSEStream
    };
    Promise.resolve().then(() => {
      if (taskCreationParams) {
        this.assertTaskHandlerCapability(request.method);
      }
    }).then(() => handler(request, fullExtra)).then(async (result) => {
      if (abortController.signal.aborted) {
        return;
      }
      const response = {
        result,
        jsonrpc: "2.0",
        id: request.id
      };
      if (relatedTaskId && this._taskMessageQueue) {
        await this._enqueueTaskMessage(relatedTaskId, {
          type: "response",
          message: response,
          timestamp: Date.now()
        }, capturedTransport?.sessionId);
      } else {
        await capturedTransport?.send(response);
      }
    }, async (error2) => {
      if (abortController.signal.aborted) {
        return;
      }
      const errorResponse = {
        jsonrpc: "2.0",
        id: request.id,
        error: {
          code: Number.isSafeInteger(error2["code"]) ? error2["code"] : ErrorCode.InternalError,
          message: error2.message ?? "Internal error",
          ...error2["data"] !== void 0 && { data: error2["data"] }
        }
      };
      if (relatedTaskId && this._taskMessageQueue) {
        await this._enqueueTaskMessage(relatedTaskId, {
          type: "error",
          message: errorResponse,
          timestamp: Date.now()
        }, capturedTransport?.sessionId);
      } else {
        await capturedTransport?.send(errorResponse);
      }
    }).catch((error2) => this._onerror(new Error(`Failed to send response: ${error2}`))).finally(() => {
      if (this._requestHandlerAbortControllers.get(request.id) === abortController) {
        this._requestHandlerAbortControllers.delete(request.id);
      }
    });
  }
  _onprogress(notification) {
    const { progressToken, ...params } = notification.params;
    const messageId = Number(progressToken);
    const handler = this._progressHandlers.get(messageId);
    if (!handler) {
      this._onerror(new Error(`Received a progress notification for an unknown token: ${JSON.stringify(notification)}`));
      return;
    }
    const responseHandler = this._responseHandlers.get(messageId);
    const timeoutInfo = this._timeoutInfo.get(messageId);
    if (timeoutInfo && responseHandler && timeoutInfo.resetTimeoutOnProgress) {
      try {
        this._resetTimeout(messageId);
      } catch (error2) {
        this._responseHandlers.delete(messageId);
        this._progressHandlers.delete(messageId);
        this._cleanupTimeout(messageId);
        responseHandler(error2);
        return;
      }
    }
    handler(params);
  }
  _onresponse(response) {
    const messageId = Number(response.id);
    const resolver = this._requestResolvers.get(messageId);
    if (resolver) {
      this._requestResolvers.delete(messageId);
      if (isJSONRPCResultResponse(response)) {
        resolver(response);
      } else {
        const error2 = new McpError(response.error.code, response.error.message, response.error.data);
        resolver(error2);
      }
      return;
    }
    const handler = this._responseHandlers.get(messageId);
    if (handler === void 0) {
      this._onerror(new Error(`Received a response for an unknown message ID: ${JSON.stringify(response)}`));
      return;
    }
    this._responseHandlers.delete(messageId);
    this._cleanupTimeout(messageId);
    let isTaskResponse = false;
    if (isJSONRPCResultResponse(response) && response.result && typeof response.result === "object") {
      const result = response.result;
      if (result.task && typeof result.task === "object") {
        const task = result.task;
        if (typeof task.taskId === "string") {
          isTaskResponse = true;
          this._taskProgressTokens.set(task.taskId, messageId);
        }
      }
    }
    if (!isTaskResponse) {
      this._progressHandlers.delete(messageId);
    }
    if (isJSONRPCResultResponse(response)) {
      handler(response);
    } else {
      const error2 = McpError.fromError(response.error.code, response.error.message, response.error.data);
      handler(error2);
    }
  }
  get transport() {
    return this._transport;
  }
  /**
   * Closes the connection.
   */
  async close() {
    await this._transport?.close();
  }
  /**
   * Sends a request and returns an AsyncGenerator that yields response messages.
   * The generator is guaranteed to end with either a 'result' or 'error' message.
   *
   * @example
   * ```typescript
   * const stream = protocol.requestStream(request, resultSchema, options);
   * for await (const message of stream) {
   *   switch (message.type) {
   *     case 'taskCreated':
   *       console.log('Task created:', message.task.taskId);
   *       break;
   *     case 'taskStatus':
   *       console.log('Task status:', message.task.status);
   *       break;
   *     case 'result':
   *       console.log('Final result:', message.result);
   *       break;
   *     case 'error':
   *       console.error('Error:', message.error);
   *       break;
   *   }
   * }
   * ```
   *
   * @experimental Use `client.experimental.tasks.requestStream()` to access this method.
   */
  async *requestStream(request, resultSchema, options) {
    const { task } = options ?? {};
    if (!task) {
      try {
        const result = await this.request(request, resultSchema, options);
        yield { type: "result", result };
      } catch (error2) {
        yield {
          type: "error",
          error: error2 instanceof McpError ? error2 : new McpError(ErrorCode.InternalError, String(error2))
        };
      }
      return;
    }
    let taskId;
    try {
      const createResult = await this.request(request, CreateTaskResultSchema, options);
      if (createResult.task) {
        taskId = createResult.task.taskId;
        yield { type: "taskCreated", task: createResult.task };
      } else {
        throw new McpError(ErrorCode.InternalError, "Task creation did not return a task");
      }
      while (true) {
        const task2 = await this.getTask({ taskId }, options);
        yield { type: "taskStatus", task: task2 };
        if (isTerminal(task2.status)) {
          if (task2.status === "completed") {
            const result = await this.getTaskResult({ taskId }, resultSchema, options);
            yield { type: "result", result };
          } else if (task2.status === "failed") {
            yield {
              type: "error",
              error: new McpError(ErrorCode.InternalError, `Task ${taskId} failed`)
            };
          } else if (task2.status === "cancelled") {
            yield {
              type: "error",
              error: new McpError(ErrorCode.InternalError, `Task ${taskId} was cancelled`)
            };
          }
          return;
        }
        if (task2.status === "input_required") {
          const result = await this.getTaskResult({ taskId }, resultSchema, options);
          yield { type: "result", result };
          return;
        }
        const pollInterval = task2.pollInterval ?? this._options?.defaultTaskPollInterval ?? 1e3;
        await new Promise((resolve) => setTimeout(resolve, pollInterval));
        options?.signal?.throwIfAborted();
      }
    } catch (error2) {
      yield {
        type: "error",
        error: error2 instanceof McpError ? error2 : new McpError(ErrorCode.InternalError, String(error2))
      };
    }
  }
  /**
   * Sends a request and waits for a response.
   *
   * Do not use this method to emit notifications! Use notification() instead.
   */
  request(request, resultSchema, options) {
    const { relatedRequestId, resumptionToken, onresumptiontoken, task, relatedTask } = options ?? {};
    return new Promise((resolve, reject) => {
      const earlyReject = (error2) => {
        reject(error2);
      };
      if (!this._transport) {
        earlyReject(new Error("Not connected"));
        return;
      }
      if (this._options?.enforceStrictCapabilities === true) {
        try {
          this.assertCapabilityForMethod(request.method);
          if (task) {
            this.assertTaskCapability(request.method);
          }
        } catch (e) {
          earlyReject(e);
          return;
        }
      }
      options?.signal?.throwIfAborted();
      const messageId = this._requestMessageId++;
      const jsonrpcRequest = {
        ...request,
        jsonrpc: "2.0",
        id: messageId
      };
      if (options?.onprogress) {
        this._progressHandlers.set(messageId, options.onprogress);
        jsonrpcRequest.params = {
          ...request.params,
          _meta: {
            ...request.params?._meta || {},
            progressToken: messageId
          }
        };
      }
      if (task) {
        jsonrpcRequest.params = {
          ...jsonrpcRequest.params,
          task
        };
      }
      if (relatedTask) {
        jsonrpcRequest.params = {
          ...jsonrpcRequest.params,
          _meta: {
            ...jsonrpcRequest.params?._meta || {},
            [RELATED_TASK_META_KEY]: relatedTask
          }
        };
      }
      const cancel = (reason) => {
        this._responseHandlers.delete(messageId);
        this._progressHandlers.delete(messageId);
        this._cleanupTimeout(messageId);
        this._transport?.send({
          jsonrpc: "2.0",
          method: "notifications/cancelled",
          params: {
            requestId: messageId,
            reason: String(reason)
          }
        }, { relatedRequestId, resumptionToken, onresumptiontoken }).catch((error3) => this._onerror(new Error(`Failed to send cancellation: ${error3}`)));
        const error2 = reason instanceof McpError ? reason : new McpError(ErrorCode.RequestTimeout, String(reason));
        reject(error2);
      };
      this._responseHandlers.set(messageId, (response) => {
        if (options?.signal?.aborted) {
          return;
        }
        if (response instanceof Error) {
          return reject(response);
        }
        try {
          const parseResult = safeParse2(resultSchema, response.result);
          if (!parseResult.success) {
            reject(parseResult.error);
          } else {
            resolve(parseResult.data);
          }
        } catch (error2) {
          reject(error2);
        }
      });
      options?.signal?.addEventListener("abort", () => {
        cancel(options?.signal?.reason);
      });
      const timeout = options?.timeout ?? DEFAULT_REQUEST_TIMEOUT_MSEC;
      const timeoutHandler = () => cancel(McpError.fromError(ErrorCode.RequestTimeout, "Request timed out", { timeout }));
      this._setupTimeout(messageId, timeout, options?.maxTotalTimeout, timeoutHandler, options?.resetTimeoutOnProgress ?? false);
      const relatedTaskId = relatedTask?.taskId;
      if (relatedTaskId) {
        const responseResolver = (response) => {
          const handler = this._responseHandlers.get(messageId);
          if (handler) {
            handler(response);
          } else {
            this._onerror(new Error(`Response handler missing for side-channeled request ${messageId}`));
          }
        };
        this._requestResolvers.set(messageId, responseResolver);
        this._enqueueTaskMessage(relatedTaskId, {
          type: "request",
          message: jsonrpcRequest,
          timestamp: Date.now()
        }).catch((error2) => {
          this._cleanupTimeout(messageId);
          reject(error2);
        });
      } else {
        this._transport.send(jsonrpcRequest, { relatedRequestId, resumptionToken, onresumptiontoken }).catch((error2) => {
          this._cleanupTimeout(messageId);
          reject(error2);
        });
      }
    });
  }
  /**
   * Gets the current status of a task.
   *
   * @experimental Use `client.experimental.tasks.getTask()` to access this method.
   */
  async getTask(params, options) {
    return this.request({ method: "tasks/get", params }, GetTaskResultSchema, options);
  }
  /**
   * Retrieves the result of a completed task.
   *
   * @experimental Use `client.experimental.tasks.getTaskResult()` to access this method.
   */
  async getTaskResult(params, resultSchema, options) {
    return this.request({ method: "tasks/result", params }, resultSchema, options);
  }
  /**
   * Lists tasks, optionally starting from a pagination cursor.
   *
   * @experimental Use `client.experimental.tasks.listTasks()` to access this method.
   */
  async listTasks(params, options) {
    return this.request({ method: "tasks/list", params }, ListTasksResultSchema, options);
  }
  /**
   * Cancels a specific task.
   *
   * @experimental Use `client.experimental.tasks.cancelTask()` to access this method.
   */
  async cancelTask(params, options) {
    return this.request({ method: "tasks/cancel", params }, CancelTaskResultSchema, options);
  }
  /**
   * Emits a notification, which is a one-way message that does not expect a response.
   */
  async notification(notification, options) {
    if (!this._transport) {
      throw new Error("Not connected");
    }
    this.assertNotificationCapability(notification.method);
    const relatedTaskId = options?.relatedTask?.taskId;
    if (relatedTaskId) {
      const jsonrpcNotification2 = {
        ...notification,
        jsonrpc: "2.0",
        params: {
          ...notification.params,
          _meta: {
            ...notification.params?._meta || {},
            [RELATED_TASK_META_KEY]: options.relatedTask
          }
        }
      };
      await this._enqueueTaskMessage(relatedTaskId, {
        type: "notification",
        message: jsonrpcNotification2,
        timestamp: Date.now()
      });
      return;
    }
    const debouncedMethods = this._options?.debouncedNotificationMethods ?? [];
    const canDebounce = debouncedMethods.includes(notification.method) && !notification.params && !options?.relatedRequestId && !options?.relatedTask;
    if (canDebounce) {
      if (this._pendingDebouncedNotifications.has(notification.method)) {
        return;
      }
      this._pendingDebouncedNotifications.add(notification.method);
      Promise.resolve().then(() => {
        this._pendingDebouncedNotifications.delete(notification.method);
        if (!this._transport) {
          return;
        }
        let jsonrpcNotification2 = {
          ...notification,
          jsonrpc: "2.0"
        };
        if (options?.relatedTask) {
          jsonrpcNotification2 = {
            ...jsonrpcNotification2,
            params: {
              ...jsonrpcNotification2.params,
              _meta: {
                ...jsonrpcNotification2.params?._meta || {},
                [RELATED_TASK_META_KEY]: options.relatedTask
              }
            }
          };
        }
        this._transport?.send(jsonrpcNotification2, options).catch((error2) => this._onerror(error2));
      });
      return;
    }
    let jsonrpcNotification = {
      ...notification,
      jsonrpc: "2.0"
    };
    if (options?.relatedTask) {
      jsonrpcNotification = {
        ...jsonrpcNotification,
        params: {
          ...jsonrpcNotification.params,
          _meta: {
            ...jsonrpcNotification.params?._meta || {},
            [RELATED_TASK_META_KEY]: options.relatedTask
          }
        }
      };
    }
    await this._transport.send(jsonrpcNotification, options);
  }
  /**
   * Registers a handler to invoke when this protocol object receives a request with the given method.
   *
   * Note that this will replace any previous request handler for the same method.
   */
  setRequestHandler(requestSchema, handler) {
    const method = getMethodLiteral(requestSchema);
    this.assertRequestHandlerCapability(method);
    this._requestHandlers.set(method, (request, extra) => {
      const parsed = parseWithCompat(requestSchema, request);
      return Promise.resolve(handler(parsed, extra));
    });
  }
  /**
   * Removes the request handler for the given method.
   */
  removeRequestHandler(method) {
    this._requestHandlers.delete(method);
  }
  /**
   * Asserts that a request handler has not already been set for the given method, in preparation for a new one being automatically installed.
   */
  assertCanSetRequestHandler(method) {
    if (this._requestHandlers.has(method)) {
      throw new Error(`A request handler for ${method} already exists, which would be overridden`);
    }
  }
  /**
   * Registers a handler to invoke when this protocol object receives a notification with the given method.
   *
   * Note that this will replace any previous notification handler for the same method.
   */
  setNotificationHandler(notificationSchema, handler) {
    const method = getMethodLiteral(notificationSchema);
    this._notificationHandlers.set(method, (notification) => {
      const parsed = parseWithCompat(notificationSchema, notification);
      return Promise.resolve(handler(parsed));
    });
  }
  /**
   * Removes the notification handler for the given method.
   */
  removeNotificationHandler(method) {
    this._notificationHandlers.delete(method);
  }
  /**
   * Cleans up the progress handler associated with a task.
   * This should be called when a task reaches a terminal status.
   */
  _cleanupTaskProgressHandler(taskId) {
    const progressToken = this._taskProgressTokens.get(taskId);
    if (progressToken !== void 0) {
      this._progressHandlers.delete(progressToken);
      this._taskProgressTokens.delete(taskId);
    }
  }
  /**
   * Enqueues a task-related message for side-channel delivery via tasks/result.
   * @param taskId The task ID to associate the message with
   * @param message The message to enqueue
   * @param sessionId Optional session ID for binding the operation to a specific session
   * @throws Error if taskStore is not configured or if enqueue fails (e.g., queue overflow)
   *
   * Note: If enqueue fails, it's the TaskMessageQueue implementation's responsibility to handle
   * the error appropriately (e.g., by failing the task, logging, etc.). The Protocol layer
   * simply propagates the error.
   */
  async _enqueueTaskMessage(taskId, message, sessionId) {
    if (!this._taskStore || !this._taskMessageQueue) {
      throw new Error("Cannot enqueue task message: taskStore and taskMessageQueue are not configured");
    }
    const maxQueueSize = this._options?.maxTaskQueueSize;
    await this._taskMessageQueue.enqueue(taskId, message, sessionId, maxQueueSize);
  }
  /**
   * Clears the message queue for a task and rejects any pending request resolvers.
   * @param taskId The task ID whose queue should be cleared
   * @param sessionId Optional session ID for binding the operation to a specific session
   */
  async _clearTaskQueue(taskId, sessionId) {
    if (this._taskMessageQueue) {
      const messages = await this._taskMessageQueue.dequeueAll(taskId, sessionId);
      for (const message of messages) {
        if (message.type === "request" && isJSONRPCRequest(message.message)) {
          const requestId = message.message.id;
          const resolver = this._requestResolvers.get(requestId);
          if (resolver) {
            resolver(new McpError(ErrorCode.InternalError, "Task cancelled or completed"));
            this._requestResolvers.delete(requestId);
          } else {
            this._onerror(new Error(`Resolver missing for request ${requestId} during task ${taskId} cleanup`));
          }
        }
      }
    }
  }
  /**
   * Waits for a task update (new messages or status change) with abort signal support.
   * Uses polling to check for updates at the task's configured poll interval.
   * @param taskId The task ID to wait for
   * @param signal Abort signal to cancel the wait
   * @returns Promise that resolves when an update occurs or rejects if aborted
   */
  async _waitForTaskUpdate(taskId, signal) {
    let interval = this._options?.defaultTaskPollInterval ?? 1e3;
    try {
      const task = await this._taskStore?.getTask(taskId);
      if (task?.pollInterval) {
        interval = task.pollInterval;
      }
    } catch {
    }
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(new McpError(ErrorCode.InvalidRequest, "Request cancelled"));
        return;
      }
      const timeoutId = setTimeout(resolve, interval);
      signal.addEventListener("abort", () => {
        clearTimeout(timeoutId);
        reject(new McpError(ErrorCode.InvalidRequest, "Request cancelled"));
      }, { once: true });
    });
  }
  requestTaskStore(request, sessionId) {
    const taskStore = this._taskStore;
    if (!taskStore) {
      throw new Error("No task store configured");
    }
    return {
      createTask: async (taskParams) => {
        if (!request) {
          throw new Error("No request provided");
        }
        return await taskStore.createTask(taskParams, request.id, {
          method: request.method,
          params: request.params
        }, sessionId);
      },
      getTask: async (taskId) => {
        const task = await taskStore.getTask(taskId, sessionId);
        if (!task) {
          throw new McpError(ErrorCode.InvalidParams, "Failed to retrieve task: Task not found");
        }
        return task;
      },
      storeTaskResult: async (taskId, status, result) => {
        await taskStore.storeTaskResult(taskId, status, result, sessionId);
        const task = await taskStore.getTask(taskId, sessionId);
        if (task) {
          const notification = TaskStatusNotificationSchema.parse({
            method: "notifications/tasks/status",
            params: task
          });
          await this.notification(notification);
          if (isTerminal(task.status)) {
            this._cleanupTaskProgressHandler(taskId);
          }
        }
      },
      getTaskResult: (taskId) => {
        return taskStore.getTaskResult(taskId, sessionId);
      },
      updateTaskStatus: async (taskId, status, statusMessage) => {
        const task = await taskStore.getTask(taskId, sessionId);
        if (!task) {
          throw new McpError(ErrorCode.InvalidParams, `Task "${taskId}" not found - it may have been cleaned up`);
        }
        if (isTerminal(task.status)) {
          throw new McpError(ErrorCode.InvalidParams, `Cannot update task "${taskId}" from terminal status "${task.status}" to "${status}". Terminal states (completed, failed, cancelled) cannot transition to other states.`);
        }
        await taskStore.updateTaskStatus(taskId, status, statusMessage, sessionId);
        const updatedTask = await taskStore.getTask(taskId, sessionId);
        if (updatedTask) {
          const notification = TaskStatusNotificationSchema.parse({
            method: "notifications/tasks/status",
            params: updatedTask
          });
          await this.notification(notification);
          if (isTerminal(updatedTask.status)) {
            this._cleanupTaskProgressHandler(taskId);
          }
        }
      },
      listTasks: (cursor) => {
        return taskStore.listTasks(cursor, sessionId);
      }
    };
  }
};
function isPlainObject2(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function mergeCapabilities(base, additional) {
  const result = { ...base };
  for (const key in additional) {
    const k = key;
    const addValue = additional[k];
    if (addValue === void 0)
      continue;
    const baseValue = result[k];
    if (isPlainObject2(baseValue) && isPlainObject2(addValue)) {
      result[k] = { ...baseValue, ...addValue };
    } else {
      result[k] = addValue;
    }
  }
  return result;
}

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/validation/ajv-provider.js
var import_ajv = __toESM(require_ajv(), 1);
var import_ajv_formats = __toESM(require_dist(), 1);
function createDefaultAjvInstance() {
  const ajv = new import_ajv.default({
    strict: false,
    validateFormats: true,
    validateSchema: false,
    allErrors: true
  });
  const addFormats = import_ajv_formats.default;
  addFormats(ajv);
  return ajv;
}
var AjvJsonSchemaValidator = class {
  /**
   * Create an AJV validator
   *
   * @param ajv - Optional pre-configured AJV instance. If not provided, a default instance will be created.
   *
   * @example
   * ```typescript
   * // Use default configuration (recommended for most cases)
   * import { AjvJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/ajv';
   * const validator = new AjvJsonSchemaValidator();
   *
   * // Or provide custom AJV instance for advanced configuration
   * import { Ajv } from 'ajv';
   * import addFormats from 'ajv-formats';
   *
   * const ajv = new Ajv({ validateFormats: true });
   * addFormats(ajv);
   * const validator = new AjvJsonSchemaValidator(ajv);
   * ```
   */
  constructor(ajv) {
    this._ajv = ajv ?? createDefaultAjvInstance();
  }
  /**
   * Create a validator for the given JSON Schema
   *
   * The validator is compiled once and can be reused multiple times.
   * If the schema has an $id, it will be cached by AJV automatically.
   *
   * @param schema - Standard JSON Schema object
   * @returns A validator function that validates input data
   */
  getValidator(schema) {
    const ajvValidator = "$id" in schema && typeof schema.$id === "string" ? this._ajv.getSchema(schema.$id) ?? this._ajv.compile(schema) : this._ajv.compile(schema);
    return (input) => {
      const valid = ajvValidator(input);
      if (valid) {
        return {
          valid: true,
          data: input,
          errorMessage: void 0
        };
      } else {
        return {
          valid: false,
          data: void 0,
          errorMessage: this._ajv.errorsText(ajvValidator.errors)
        };
      }
    };
  }
};

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/experimental/tasks/server.js
var ExperimentalServerTasks = class {
  constructor(_server) {
    this._server = _server;
  }
  /**
   * Sends a request and returns an AsyncGenerator that yields response messages.
   * The generator is guaranteed to end with either a 'result' or 'error' message.
   *
   * This method provides streaming access to request processing, allowing you to
   * observe intermediate task status updates for task-augmented requests.
   *
   * @param request - The request to send
   * @param resultSchema - Zod schema for validating the result
   * @param options - Optional request options (timeout, signal, task creation params, etc.)
   * @returns AsyncGenerator that yields ResponseMessage objects
   *
   * @experimental
   */
  requestStream(request, resultSchema, options) {
    return this._server.requestStream(request, resultSchema, options);
  }
  /**
   * Sends a sampling request and returns an AsyncGenerator that yields response messages.
   * The generator is guaranteed to end with either a 'result' or 'error' message.
   *
   * For task-augmented requests, yields 'taskCreated' and 'taskStatus' messages
   * before the final result.
   *
   * @example
   * ```typescript
   * const stream = server.experimental.tasks.createMessageStream({
   *     messages: [{ role: 'user', content: { type: 'text', text: 'Hello' } }],
   *     maxTokens: 100
   * }, {
   *     onprogress: (progress) => {
   *         // Handle streaming tokens via progress notifications
   *         console.log('Progress:', progress.message);
   *     }
   * });
   *
   * for await (const message of stream) {
   *     switch (message.type) {
   *         case 'taskCreated':
   *             console.log('Task created:', message.task.taskId);
   *             break;
   *         case 'taskStatus':
   *             console.log('Task status:', message.task.status);
   *             break;
   *         case 'result':
   *             console.log('Final result:', message.result);
   *             break;
   *         case 'error':
   *             console.error('Error:', message.error);
   *             break;
   *     }
   * }
   * ```
   *
   * @param params - The sampling request parameters
   * @param options - Optional request options (timeout, signal, task creation params, onprogress, etc.)
   * @returns AsyncGenerator that yields ResponseMessage objects
   *
   * @experimental
   */
  createMessageStream(params, options) {
    const clientCapabilities = this._server.getClientCapabilities();
    if ((params.tools || params.toolChoice) && !clientCapabilities?.sampling?.tools) {
      throw new Error("Client does not support sampling tools capability.");
    }
    if (params.messages.length > 0) {
      const lastMessage = params.messages[params.messages.length - 1];
      const lastContent = Array.isArray(lastMessage.content) ? lastMessage.content : [lastMessage.content];
      const hasToolResults = lastContent.some((c) => c.type === "tool_result");
      const previousMessage = params.messages.length > 1 ? params.messages[params.messages.length - 2] : void 0;
      const previousContent = previousMessage ? Array.isArray(previousMessage.content) ? previousMessage.content : [previousMessage.content] : [];
      const hasPreviousToolUse = previousContent.some((c) => c.type === "tool_use");
      if (hasToolResults) {
        if (lastContent.some((c) => c.type !== "tool_result")) {
          throw new Error("The last message must contain only tool_result content if any is present");
        }
        if (!hasPreviousToolUse) {
          throw new Error("tool_result blocks are not matching any tool_use from the previous message");
        }
      }
      if (hasPreviousToolUse) {
        const toolUseIds = new Set(previousContent.filter((c) => c.type === "tool_use").map((c) => c.id));
        const toolResultIds = new Set(lastContent.filter((c) => c.type === "tool_result").map((c) => c.toolUseId));
        if (toolUseIds.size !== toolResultIds.size || ![...toolUseIds].every((id) => toolResultIds.has(id))) {
          throw new Error("ids of tool_result blocks and tool_use blocks from previous message do not match");
        }
      }
    }
    return this.requestStream({
      method: "sampling/createMessage",
      params
    }, CreateMessageResultSchema, options);
  }
  /**
   * Sends an elicitation request and returns an AsyncGenerator that yields response messages.
   * The generator is guaranteed to end with either a 'result' or 'error' message.
   *
   * For task-augmented requests (especially URL-based elicitation), yields 'taskCreated'
   * and 'taskStatus' messages before the final result.
   *
   * @example
   * ```typescript
   * const stream = server.experimental.tasks.elicitInputStream({
   *     mode: 'url',
   *     message: 'Please authenticate',
   *     elicitationId: 'auth-123',
   *     url: 'https://example.com/auth'
   * }, {
   *     task: { ttl: 300000 } // Task-augmented for long-running auth flow
   * });
   *
   * for await (const message of stream) {
   *     switch (message.type) {
   *         case 'taskCreated':
   *             console.log('Task created:', message.task.taskId);
   *             break;
   *         case 'taskStatus':
   *             console.log('Task status:', message.task.status);
   *             break;
   *         case 'result':
   *             console.log('User action:', message.result.action);
   *             break;
   *         case 'error':
   *             console.error('Error:', message.error);
   *             break;
   *     }
   * }
   * ```
   *
   * @param params - The elicitation request parameters
   * @param options - Optional request options (timeout, signal, task creation params, etc.)
   * @returns AsyncGenerator that yields ResponseMessage objects
   *
   * @experimental
   */
  elicitInputStream(params, options) {
    const clientCapabilities = this._server.getClientCapabilities();
    const mode = params.mode ?? "form";
    switch (mode) {
      case "url": {
        if (!clientCapabilities?.elicitation?.url) {
          throw new Error("Client does not support url elicitation.");
        }
        break;
      }
      case "form": {
        if (!clientCapabilities?.elicitation?.form) {
          throw new Error("Client does not support form elicitation.");
        }
        break;
      }
    }
    const normalizedParams = mode === "form" && params.mode === void 0 ? { ...params, mode: "form" } : params;
    return this.requestStream({
      method: "elicitation/create",
      params: normalizedParams
    }, ElicitResultSchema, options);
  }
  /**
   * Gets the current status of a task.
   *
   * @param taskId - The task identifier
   * @param options - Optional request options
   * @returns The task status
   *
   * @experimental
   */
  async getTask(taskId, options) {
    return this._server.getTask({ taskId }, options);
  }
  /**
   * Retrieves the result of a completed task.
   *
   * @param taskId - The task identifier
   * @param resultSchema - Zod schema for validating the result
   * @param options - Optional request options
   * @returns The task result
   *
   * @experimental
   */
  async getTaskResult(taskId, resultSchema, options) {
    return this._server.getTaskResult({ taskId }, resultSchema, options);
  }
  /**
   * Lists tasks with optional pagination.
   *
   * @param cursor - Optional pagination cursor
   * @param options - Optional request options
   * @returns List of tasks with optional next cursor
   *
   * @experimental
   */
  async listTasks(cursor, options) {
    return this._server.listTasks(cursor ? { cursor } : void 0, options);
  }
  /**
   * Cancels a running task.
   *
   * @param taskId - The task identifier
   * @param options - Optional request options
   *
   * @experimental
   */
  async cancelTask(taskId, options) {
    return this._server.cancelTask({ taskId }, options);
  }
};

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/experimental/tasks/helpers.js
function assertToolsCallTaskCapability(requests, method, entityName) {
  if (!requests) {
    throw new Error(`${entityName} does not support task creation (required for ${method})`);
  }
  switch (method) {
    case "tools/call":
      if (!requests.tools?.call) {
        throw new Error(`${entityName} does not support task creation for tools/call (required for ${method})`);
      }
      break;
    default:
      break;
  }
}
function assertClientRequestTaskCapability(requests, method, entityName) {
  if (!requests) {
    throw new Error(`${entityName} does not support task creation (required for ${method})`);
  }
  switch (method) {
    case "sampling/createMessage":
      if (!requests.sampling?.createMessage) {
        throw new Error(`${entityName} does not support task creation for sampling/createMessage (required for ${method})`);
      }
      break;
    case "elicitation/create":
      if (!requests.elicitation?.create) {
        throw new Error(`${entityName} does not support task creation for elicitation/create (required for ${method})`);
      }
      break;
    default:
      break;
  }
}

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/server/index.js
var Server = class extends Protocol {
  /**
   * Initializes this server with the given name and version information.
   */
  constructor(_serverInfo, options) {
    super(options);
    this._serverInfo = _serverInfo;
    this._loggingLevels = /* @__PURE__ */ new Map();
    this.LOG_LEVEL_SEVERITY = new Map(LoggingLevelSchema.options.map((level, index) => [level, index]));
    this.isMessageIgnored = (level, sessionId) => {
      const currentLevel = this._loggingLevels.get(sessionId);
      return currentLevel ? this.LOG_LEVEL_SEVERITY.get(level) < this.LOG_LEVEL_SEVERITY.get(currentLevel) : false;
    };
    this._capabilities = options?.capabilities ?? {};
    this._instructions = options?.instructions;
    this._jsonSchemaValidator = options?.jsonSchemaValidator ?? new AjvJsonSchemaValidator();
    this.setRequestHandler(InitializeRequestSchema, (request) => this._oninitialize(request));
    this.setNotificationHandler(InitializedNotificationSchema, () => this.oninitialized?.());
    if (this._capabilities.logging) {
      this.setRequestHandler(SetLevelRequestSchema, async (request, extra) => {
        const transportSessionId = extra.sessionId || extra.requestInfo?.headers["mcp-session-id"] || void 0;
        const { level } = request.params;
        const parseResult = LoggingLevelSchema.safeParse(level);
        if (parseResult.success) {
          this._loggingLevels.set(transportSessionId, parseResult.data);
        }
        return {};
      });
    }
  }
  /**
   * Access experimental features.
   *
   * WARNING: These APIs are experimental and may change without notice.
   *
   * @experimental
   */
  get experimental() {
    if (!this._experimental) {
      this._experimental = {
        tasks: new ExperimentalServerTasks(this)
      };
    }
    return this._experimental;
  }
  /**
   * Registers new capabilities. This can only be called before connecting to a transport.
   *
   * The new capabilities will be merged with any existing capabilities previously given (e.g., at initialization).
   */
  registerCapabilities(capabilities) {
    if (this.transport) {
      throw new Error("Cannot register capabilities after connecting to transport");
    }
    this._capabilities = mergeCapabilities(this._capabilities, capabilities);
  }
  /**
   * Override request handler registration to enforce server-side validation for tools/call.
   */
  setRequestHandler(requestSchema, handler) {
    const shape = getObjectShape(requestSchema);
    const methodSchema = shape?.method;
    if (!methodSchema) {
      throw new Error("Schema is missing a method literal");
    }
    let methodValue;
    if (isZ4Schema(methodSchema)) {
      const v4Schema = methodSchema;
      const v4Def = v4Schema._zod?.def;
      methodValue = v4Def?.value ?? v4Schema.value;
    } else {
      const v3Schema = methodSchema;
      const legacyDef = v3Schema._def;
      methodValue = legacyDef?.value ?? v3Schema.value;
    }
    if (typeof methodValue !== "string") {
      throw new Error("Schema method literal must be a string");
    }
    const method = methodValue;
    if (method === "tools/call") {
      const wrappedHandler = async (request, extra) => {
        const validatedRequest = safeParse2(CallToolRequestSchema, request);
        if (!validatedRequest.success) {
          const errorMessage = validatedRequest.error instanceof Error ? validatedRequest.error.message : String(validatedRequest.error);
          throw new McpError(ErrorCode.InvalidParams, `Invalid tools/call request: ${errorMessage}`);
        }
        const { params } = validatedRequest.data;
        const result = await Promise.resolve(handler(request, extra));
        if (params.task) {
          const taskValidationResult = safeParse2(CreateTaskResultSchema, result);
          if (!taskValidationResult.success) {
            const errorMessage = taskValidationResult.error instanceof Error ? taskValidationResult.error.message : String(taskValidationResult.error);
            throw new McpError(ErrorCode.InvalidParams, `Invalid task creation result: ${errorMessage}`);
          }
          return taskValidationResult.data;
        }
        const validationResult = safeParse2(CallToolResultSchema, result);
        if (!validationResult.success) {
          const errorMessage = validationResult.error instanceof Error ? validationResult.error.message : String(validationResult.error);
          throw new McpError(ErrorCode.InvalidParams, `Invalid tools/call result: ${errorMessage}`);
        }
        return validationResult.data;
      };
      return super.setRequestHandler(requestSchema, wrappedHandler);
    }
    return super.setRequestHandler(requestSchema, handler);
  }
  assertCapabilityForMethod(method) {
    switch (method) {
      case "sampling/createMessage":
        if (!this._clientCapabilities?.sampling) {
          throw new Error(`Client does not support sampling (required for ${method})`);
        }
        break;
      case "elicitation/create":
        if (!this._clientCapabilities?.elicitation) {
          throw new Error(`Client does not support elicitation (required for ${method})`);
        }
        break;
      case "roots/list":
        if (!this._clientCapabilities?.roots) {
          throw new Error(`Client does not support listing roots (required for ${method})`);
        }
        break;
      case "ping":
        break;
    }
  }
  assertNotificationCapability(method) {
    switch (method) {
      case "notifications/message":
        if (!this._capabilities.logging) {
          throw new Error(`Server does not support logging (required for ${method})`);
        }
        break;
      case "notifications/resources/updated":
      case "notifications/resources/list_changed":
        if (!this._capabilities.resources) {
          throw new Error(`Server does not support notifying about resources (required for ${method})`);
        }
        break;
      case "notifications/tools/list_changed":
        if (!this._capabilities.tools) {
          throw new Error(`Server does not support notifying of tool list changes (required for ${method})`);
        }
        break;
      case "notifications/prompts/list_changed":
        if (!this._capabilities.prompts) {
          throw new Error(`Server does not support notifying of prompt list changes (required for ${method})`);
        }
        break;
      case "notifications/elicitation/complete":
        if (!this._clientCapabilities?.elicitation?.url) {
          throw new Error(`Client does not support URL elicitation (required for ${method})`);
        }
        break;
      case "notifications/cancelled":
        break;
      case "notifications/progress":
        break;
    }
  }
  assertRequestHandlerCapability(method) {
    if (!this._capabilities) {
      return;
    }
    switch (method) {
      case "completion/complete":
        if (!this._capabilities.completions) {
          throw new Error(`Server does not support completions (required for ${method})`);
        }
        break;
      case "logging/setLevel":
        if (!this._capabilities.logging) {
          throw new Error(`Server does not support logging (required for ${method})`);
        }
        break;
      case "prompts/get":
      case "prompts/list":
        if (!this._capabilities.prompts) {
          throw new Error(`Server does not support prompts (required for ${method})`);
        }
        break;
      case "resources/list":
      case "resources/templates/list":
      case "resources/read":
        if (!this._capabilities.resources) {
          throw new Error(`Server does not support resources (required for ${method})`);
        }
        break;
      case "tools/call":
      case "tools/list":
        if (!this._capabilities.tools) {
          throw new Error(`Server does not support tools (required for ${method})`);
        }
        break;
      case "tasks/get":
      case "tasks/list":
      case "tasks/result":
      case "tasks/cancel":
        if (!this._capabilities.tasks) {
          throw new Error(`Server does not support tasks capability (required for ${method})`);
        }
        break;
      case "ping":
      case "initialize":
        break;
    }
  }
  assertTaskCapability(method) {
    assertClientRequestTaskCapability(this._clientCapabilities?.tasks?.requests, method, "Client");
  }
  assertTaskHandlerCapability(method) {
    if (!this._capabilities) {
      return;
    }
    assertToolsCallTaskCapability(this._capabilities.tasks?.requests, method, "Server");
  }
  async _oninitialize(request) {
    const requestedVersion = request.params.protocolVersion;
    this._clientCapabilities = request.params.capabilities;
    this._clientVersion = request.params.clientInfo;
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requestedVersion) ? requestedVersion : LATEST_PROTOCOL_VERSION;
    return {
      protocolVersion,
      capabilities: this.getCapabilities(),
      serverInfo: this._serverInfo,
      ...this._instructions && { instructions: this._instructions }
    };
  }
  /**
   * After initialization has completed, this will be populated with the client's reported capabilities.
   */
  getClientCapabilities() {
    return this._clientCapabilities;
  }
  /**
   * After initialization has completed, this will be populated with information about the client's name and version.
   */
  getClientVersion() {
    return this._clientVersion;
  }
  getCapabilities() {
    return this._capabilities;
  }
  async ping() {
    return this.request({ method: "ping" }, EmptyResultSchema);
  }
  // Implementation
  async createMessage(params, options) {
    if (params.tools || params.toolChoice) {
      if (!this._clientCapabilities?.sampling?.tools) {
        throw new Error("Client does not support sampling tools capability.");
      }
    }
    if (params.messages.length > 0) {
      const lastMessage = params.messages[params.messages.length - 1];
      const lastContent = Array.isArray(lastMessage.content) ? lastMessage.content : [lastMessage.content];
      const hasToolResults = lastContent.some((c) => c.type === "tool_result");
      const previousMessage = params.messages.length > 1 ? params.messages[params.messages.length - 2] : void 0;
      const previousContent = previousMessage ? Array.isArray(previousMessage.content) ? previousMessage.content : [previousMessage.content] : [];
      const hasPreviousToolUse = previousContent.some((c) => c.type === "tool_use");
      if (hasToolResults) {
        if (lastContent.some((c) => c.type !== "tool_result")) {
          throw new Error("The last message must contain only tool_result content if any is present");
        }
        if (!hasPreviousToolUse) {
          throw new Error("tool_result blocks are not matching any tool_use from the previous message");
        }
      }
      if (hasPreviousToolUse) {
        const toolUseIds = new Set(previousContent.filter((c) => c.type === "tool_use").map((c) => c.id));
        const toolResultIds = new Set(lastContent.filter((c) => c.type === "tool_result").map((c) => c.toolUseId));
        if (toolUseIds.size !== toolResultIds.size || ![...toolUseIds].every((id) => toolResultIds.has(id))) {
          throw new Error("ids of tool_result blocks and tool_use blocks from previous message do not match");
        }
      }
    }
    if (params.tools) {
      return this.request({ method: "sampling/createMessage", params }, CreateMessageResultWithToolsSchema, options);
    }
    return this.request({ method: "sampling/createMessage", params }, CreateMessageResultSchema, options);
  }
  /**
   * Creates an elicitation request for the given parameters.
   * For backwards compatibility, `mode` may be omitted for form requests and will default to `'form'`.
   * @param params The parameters for the elicitation request.
   * @param options Optional request options.
   * @returns The result of the elicitation request.
   */
  async elicitInput(params, options) {
    const mode = params.mode ?? "form";
    switch (mode) {
      case "url": {
        if (!this._clientCapabilities?.elicitation?.url) {
          throw new Error("Client does not support url elicitation.");
        }
        const urlParams = params;
        return this.request({ method: "elicitation/create", params: urlParams }, ElicitResultSchema, options);
      }
      case "form": {
        if (!this._clientCapabilities?.elicitation?.form) {
          throw new Error("Client does not support form elicitation.");
        }
        const formParams = params.mode === "form" ? params : { ...params, mode: "form" };
        const result = await this.request({ method: "elicitation/create", params: formParams }, ElicitResultSchema, options);
        if (result.action === "accept" && result.content && formParams.requestedSchema) {
          try {
            const validator = this._jsonSchemaValidator.getValidator(formParams.requestedSchema);
            const validationResult = validator(result.content);
            if (!validationResult.valid) {
              throw new McpError(ErrorCode.InvalidParams, `Elicitation response content does not match requested schema: ${validationResult.errorMessage}`);
            }
          } catch (error2) {
            if (error2 instanceof McpError) {
              throw error2;
            }
            throw new McpError(ErrorCode.InternalError, `Error validating elicitation response: ${error2 instanceof Error ? error2.message : String(error2)}`);
          }
        }
        return result;
      }
    }
  }
  /**
   * Creates a reusable callback that, when invoked, will send a `notifications/elicitation/complete`
   * notification for the specified elicitation ID.
   *
   * @param elicitationId The ID of the elicitation to mark as complete.
   * @param options Optional notification options. Useful when the completion notification should be related to a prior request.
   * @returns A function that emits the completion notification when awaited.
   */
  createElicitationCompletionNotifier(elicitationId, options) {
    if (!this._clientCapabilities?.elicitation?.url) {
      throw new Error("Client does not support URL elicitation (required for notifications/elicitation/complete)");
    }
    return () => this.notification({
      method: "notifications/elicitation/complete",
      params: {
        elicitationId
      }
    }, options);
  }
  async listRoots(params, options) {
    return this.request({ method: "roots/list", params }, ListRootsResultSchema, options);
  }
  /**
   * Sends a logging message to the client, if connected.
   * Note: You only need to send the parameters object, not the entire JSON RPC message
   * @see LoggingMessageNotification
   * @param params
   * @param sessionId optional for stateless and backward compatibility
   */
  async sendLoggingMessage(params, sessionId) {
    if (this._capabilities.logging) {
      if (!this.isMessageIgnored(params.level, sessionId)) {
        return this.notification({ method: "notifications/message", params });
      }
    }
  }
  async sendResourceUpdated(params) {
    return this.notification({
      method: "notifications/resources/updated",
      params
    });
  }
  async sendResourceListChanged() {
    return this.notification({
      method: "notifications/resources/list_changed"
    });
  }
  async sendToolListChanged() {
    return this.notification({ method: "notifications/tools/list_changed" });
  }
  async sendPromptListChanged() {
    return this.notification({ method: "notifications/prompts/list_changed" });
  }
};

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/server/stdio.js
import process3 from "node:process";

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/shared/stdio.js
var ReadBuffer = class {
  append(chunk) {
    this._buffer = this._buffer ? Buffer.concat([this._buffer, chunk]) : chunk;
  }
  readMessage() {
    if (!this._buffer) {
      return null;
    }
    const index = this._buffer.indexOf("\n");
    if (index === -1) {
      return null;
    }
    const line = this._buffer.toString("utf8", 0, index).replace(/\r$/, "");
    this._buffer = this._buffer.subarray(index + 1);
    return deserializeMessage(line);
  }
  clear() {
    this._buffer = void 0;
  }
};
function deserializeMessage(line) {
  return JSONRPCMessageSchema.parse(JSON.parse(line));
}
function serializeMessage(message) {
  return JSON.stringify(message) + "\n";
}

// mcp/node_modules/@modelcontextprotocol/sdk/dist/esm/server/stdio.js
var StdioServerTransport = class {
  constructor(_stdin = process3.stdin, _stdout = process3.stdout) {
    this._stdin = _stdin;
    this._stdout = _stdout;
    this._readBuffer = new ReadBuffer();
    this._started = false;
    this._ondata = (chunk) => {
      this._readBuffer.append(chunk);
      this.processReadBuffer();
    };
    this._onerror = (error2) => {
      this.onerror?.(error2);
    };
  }
  /**
   * Starts listening for messages on stdin.
   */
  async start() {
    if (this._started) {
      throw new Error("StdioServerTransport already started! If using Server class, note that connect() calls start() automatically.");
    }
    this._started = true;
    this._stdin.on("data", this._ondata);
    this._stdin.on("error", this._onerror);
  }
  processReadBuffer() {
    while (true) {
      try {
        const message = this._readBuffer.readMessage();
        if (message === null) {
          break;
        }
        this.onmessage?.(message);
      } catch (error2) {
        this.onerror?.(error2);
      }
    }
  }
  async close() {
    this._stdin.off("data", this._ondata);
    this._stdin.off("error", this._onerror);
    const remainingDataListeners = this._stdin.listenerCount("data");
    if (remainingDataListeners === 0) {
      this._stdin.pause();
    }
    this._readBuffer.clear();
    this.onclose?.();
  }
  send(message) {
    return new Promise((resolve) => {
      const json = serializeMessage(message);
      if (this._stdout.write(json)) {
        resolve();
      } else {
        this._stdout.once("drain", resolve);
      }
    });
  }
};

// engine/skills.mjs
var SKILL_SCOPES = Object.freeze(["noggin", "item", "both"]);
var SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
var MAX_SKILL_NAME_LENGTH = 64;
var SKILL_LINE_BREAK = /[\r\n]/;
var APPLIES_TO_STATUSES = Object.freeze(["draft", "pending", "in_progress", "done"]);
var APPLIES_TO_FLAGS = Object.freeze(["waiting", "paused", "archived"]);
function normalizeSkillAppliesTo(raw) {
  if (raw === void 0) return void 0;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("skill appliesTo must be an object");
  }
  for (const key of Object.keys(raw)) {
    if (key !== "status" && !APPLIES_TO_FLAGS.includes(key)) {
      throw new Error(`skill appliesTo has unknown condition '${key}'; use status, ${APPLIES_TO_FLAGS.join(", ")}`);
    }
  }
  const out = {};
  if (raw.status !== void 0) {
    if (!Array.isArray(raw.status) || raw.status.length === 0 || !raw.status.every((s) => APPLIES_TO_STATUSES.includes(s))) {
      throw new Error(`skill appliesTo.status must list one or more of: ${APPLIES_TO_STATUSES.join(", ")}`);
    }
    const status = APPLIES_TO_STATUSES.filter((s) => raw.status.includes(s));
    if (status.length < APPLIES_TO_STATUSES.length) out.status = status;
  }
  for (const flag of APPLIES_TO_FLAGS) {
    if (raw[flag] === void 0) continue;
    if (typeof raw[flag] !== "boolean") throw new Error(`skill appliesTo.${flag} must be true or false`);
    out[flag] = raw[flag];
  }
  if (out.status?.length === 1 && out.status[0] === "done") {
    const never2 = out.waiting ? "waiting" : out.paused ? "paused" : null;
    if (never2) throw new Error(`skill appliesTo can never match: a done item is never ${never2}`);
  }
  return Object.keys(out).length > 0 ? out : void 0;
}
function formatSkillAppliesTo(appliesTo) {
  if (!appliesTo) return "";
  return [
    ...appliesTo.status ? [APPLIES_TO_STATUSES.filter((s) => appliesTo.status.includes(s)).join(" or ")] : [],
    ...APPLIES_TO_FLAGS.filter((f) => appliesTo[f] !== void 0).map((f) => appliesTo[f] ? f : `not ${f}`)
  ].join(", ");
}
function cloneAppliesTo(appliesTo) {
  return { ...appliesTo, ...appliesTo.status ? { status: [...appliesTo.status] } : {} };
}
function isValidSkillName(name) {
  return typeof name === "string" && name.length >= 1 && name.length <= MAX_SKILL_NAME_LENGTH && SKILL_NAME_PATTERN.test(name);
}
function isBuiltinSkillName(name) {
  const needle = normalizeLookupName(name);
  return Boolean(needle) && BUILTIN_SKILLS.some((s) => s.name.toLowerCase() === needle);
}
function normalizeSkill(raw, { defaultScope } = {}) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("skill must be an object");
  }
  if (typeof raw.name !== "string") {
    throw new Error("skill name must be a string");
  }
  const name = raw.name.trim();
  if (!isValidSkillName(name)) {
    throw new Error(`skill name '${name}' must be lowercase kebab-case (a-z, 0-9, hyphens; 1-${MAX_SKILL_NAME_LENGTH} chars)`);
  }
  const rawDesc = raw.description === void 0 ? "" : raw.description;
  if (typeof rawDesc !== "string") {
    throw new Error("skill description must be a string");
  }
  const description = rawDesc.trim();
  if (SKILL_LINE_BREAK.test(description)) {
    throw new Error("skill description must be one line");
  }
  const scope = raw.scope === void 0 && defaultScope !== void 0 ? defaultScope : raw.scope;
  if (!SKILL_SCOPES.includes(scope)) {
    throw new Error(`skill scope must be one of: ${SKILL_SCOPES.join(", ")}`);
  }
  if (typeof raw.body !== "string" || !raw.body.trim()) {
    throw new Error("skill body must be a non-empty string");
  }
  const body = raw.body.trim();
  const appliesTo = normalizeSkillAppliesTo(raw.appliesTo);
  if (appliesTo && scope === "noggin") {
    throw new Error("skill appliesTo needs scope item or both; a noggin skill has no item to match");
  }
  return { name, description, scope, ...appliesTo ? { appliesTo } : {}, body };
}
function skillsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i].name !== bl[i].name || al[i].description !== bl[i].description || al[i].scope !== bl[i].scope || formatSkillAppliesTo(al[i].appliesTo) !== formatSkillAppliesTo(bl[i].appliesTo) || al[i].body !== bl[i].body) return false;
  }
  return true;
}
function cloneSkills(list) {
  return (list || []).map((s) => ({
    name: s.name,
    description: s.description,
    scope: s.scope,
    ...s.appliesTo ? { appliesTo: cloneAppliesTo(s.appliesTo) } : {},
    body: s.body
  }));
}
var STATUS_BODY = `Produce a clear, scannable Markdown status report from the target noggin (or the specified item/branch).

## Steps

1. **Read the tree with history.** Call \`noggin_show\` with \`withHistory: true\` (plus \`key\` and \`withDescendants: true\` when scoped to a specific item or branch). Omit \`archived\` items (\`excludeStates: ["archived"]\`) unless the user explicitly asks to include archived work. Keep \`done\` items visible so recent completions are captured.
2. **Apply any user filters.** Honor any window, focus area, audience, or output path the user mentioned (for example "last 24h", "this week", "exec summary", or a file path). If no time window is specified, highlight activity from the last 7 days (or the most recent wave of activity if the noggin is quieter).
3. **Synthesize \u2014 don't dump raw logs.** Structure the report cleanly:
   - **Headline**: 1\u20132 sentences summarizing what moved forward, what is actively in flight, and the biggest blocker or risk.
   - **Completed**: items finished in the window, with a short outcome from their notes when helpful.
   - **In progress**: active (\`\u25D1\`) items and where each stands based on its latest notes.
   - **Waiting / blocked / paused**: waiting (\`\u2296\`) items with what they depend on; include paused (\`\u29B7\`) items only when relevant to the scope.
   - **Up next**: the highest-priority ready (\`\u25CB\`) items.
4. **Formatting rules.**
   - Reference items by outline path and title (e.g., \`33.2 Increment 1: Built-in skills live in chat\`), not raw internal keys unless the user asks for keys.
   - Omit empty sections rather than printing "None" placeholders everywhere.
   - If the user supplied an output file path, write the Markdown document there; otherwise present it directly in chat.
5. **Notify in the noggin.** Call \`noggin_notify\` with the 1-line headline in \`summary\` and the Markdown report in \`body\` (anchored to \`itemKey\` when branch-scoped, or omitted for the whole noggin).`;
var PLAN_BODY = `Review any partial plan and surrounding context for a target noggin item, resolve gaps with the user, and build out the plan directly in the noggin.

## Steps

1. **Identify and inspect the target item.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`done\` and \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. If the target is ambiguous, ask which item they want planned before mutating the noggin.
2. **Ground the plan in real context.**
   - Review existing child items, prerequisites, notes, and attachments on the target item and its surrounding branch.
   - Read attached files/URLs and directly relevant workspace files (code, docs, specs, or existing plans) so the plan reflects actual architecture, constraints, and prior decisions rather than generic boilerplate.
3. **Assess what is already planned vs. what is missing.**
   - Identify what is already covered and where gaps, ambiguities, risks, or open design decisions remain (unclear goals or scope boundaries, missing prerequisites, oversized/vague tasks, or missing verification/validation expectations).
   - If consequential product, scope, or design decisions need human input before locking in a plan, ask concise, specific questions (with concrete recommended defaults) \u2014 and post them via \`noggin_notify\` with concrete \`reply\` choices rather than guessing silently. When enough context already exists to form a solid plan, go ahead and build it out in the noggin while calling out assumptions and open decisions explicitly.
4. **Build out or refine the plan in the noggin.**
   - Follow noggin's item bar: each child item should outlive a single turn, represent a real increment, design area, investigation, decision, dependency, or substantive validation step. Keep tiny mechanical steps ("run tests", "fix import") out of the noggin.
   - Build on existing children rather than duplicating them; never delete items that have notes or children without asking the user first.
   - Give each item a specific, outcome-oriented title. Record non-obvious scope boundaries, approach decisions, or acceptance/validation criteria in concise \`notes\`, attach relevant files/docs with \`attachments\`, and wire real ordering constraints with \`%ref\` handles and \`prerequisites\` (leaving independent tasks unblocked).
   - Use \`draft\` status for speculative items or items awaiting a decision when appropriate, and prefer one atomic \`noggin_add\` call (\`into: <targetKey>\`, \`items: [...]\`) when adding multiple siblings or a subtree.
5. **Report back and notify.** Summarize the resulting plan briefly, highlight open questions, assumptions, or items awaiting human input, and post a \`noggin_notify\` card on the target item with the summary and clear next-step choices (for example \`Start build\` as a \`reply\` choice or wrap-up actions).`;
var BUILD_BODY = `Implement a target noggin item (and its subtree), verifying plan readiness first and keeping the noggin up to date as you build.

## Steps

1. **Identify and inspect the target item.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`done\` and \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. If the target is ambiguous, ask which item they want built before starting.
   - Read attached files/URLs and inspect the relevant workspace code so you understand the current state on disk.
2. **Assess plan readiness before editing code.**
   Evaluate whether the item and its subtree are clear and unblocked enough to implement safely:
   - **Ready**: the goal, scope, and approach are clear from the item, subtree, notes, attachments, and codebase, with no blocking open prerequisites or unresolved high-impact decisions. Proceed to step 3.
   - **Partially ready**: part of the slice is clear and unblocked, while other subtasks are \`draft\`, \`waiting\`, or still fuzzy. Briefly explain what is ready vs. open. If there is a clean, self-contained unblocked increment, either confirm with the user or implement only the unambiguous part \u2014 never guess silently through consequential design choices.
   - **Incomplete or blocked**: the item is still a vague stub or \`draft\` without clear intent/acceptance criteria, is \`paused\`, or has blocking open prerequisites or unresolved decisions. **Stop before editing code**, summarize concisely what is missing or blocking, and call \`noggin_notify\` on the item with concrete \`reply\` choices (e.g., clarify the open questions, run \`plan\` first, or proceed under stated assumptions) so the user can unblock it cleanly.
3. **Build iteratively and keep the noggin current.**
   - Mark the target item (and the specific child item you are actively building) \`in_progress\` via \`noggin_edit\`.
   - Work through ready child items in prerequisite order (or implement the leaf item directly). Keep fine-grained execution steps in your own todo list rather than cluttering the noggin.
   - Run targeted verification (tests, typecheck, or build covering your changes) as you implement each increment.
   - As you progress, mark finished child items \`done\` (\`noggin_done\`), record non-obvious decisions, caveats, or verification results in concise notes (\`noggin_note\`), and capture newly discovered bugs, follow-ups, or blockers as child items (wiring prerequisites if they block current work).
   - If you hit an unexpected blocker or design decision mid-build, add a prerequisite item for it, leave a brief handoff note on the blocked item, and post a \`noggin_notify\` question with concrete \`reply\` choices rather than working around it silently.
4. **Wrap up and notify.**
   - Mark the target item \`done\` once it and its required children are complete and verified; if manual verification or follow-up items remain, leave the parent open and state clearly what is left.
   - Summarize what was built, what was verified, and any remaining items, and post a \`noggin_notify\` wrap-up card on the target item (offering a primary wrap-up button if left open for user verification).`;
var VALIDATE_BODY = `Validate a target noggin item and its subtree against existing validation criteria or derived checks, and record concrete outcomes in the noggin.

## Steps

1. **Identify and inspect the target item and full subtree.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. Keep \`done\` children visible so completed work is validated too. If the target is ambiguous, ask which item they want validated.
   - Read attached files/URLs and inspect the actual workspace artifacts or changes backing the slice (e.g., source files, tests, docs, \`git status\` / \`git diff\`).
2. **Collect existing validation steps \u2014 or derive a validation plan.**
   - **Use what's already in the slice first:** look for explicit validation or testing child items, acceptance criteria in notes, attached specs, or linked test checklists.
   - **Fill in missing coverage:** when no validation steps exist (or existing ones leave obvious gaps), derive a focused, risk-based checklist from what the item and subtree claim to deliver \u2014 covering functional requirements, edge cases, regressions, automated checks (tests, typecheck, build, lint), and any manual/interactive checks that require a human or live environment.
   - If acceptance criteria are too ambiguous to judge pass/fail meaningfully, briefly ask the user to confirm what matters most before running heavy checks.
3. **Execute every check you can verify directly.**
   - Run relevant automated tests, builds, typechecks, linters, smoke checks, and direct code/artifact reviews against each criterion.
   - Verify actual behavior and concrete evidence rather than trusting item statuses alone. Clearly mark anything you could not run or observe directly (e.g., manual UX checks, external systems, skipped suites) as **Not verified** instead of passing.
4. **Record outcomes in the noggin.**
   - Mark explicit validation child items \`done\` only when they pass (adding a short note with what was run and observed when useful).
   - For failures, regressions, or missing requirements: add clear, reproducible notes on the affected item(s), or add concrete child items under the target (and wire them as prerequisites if they block completion). If a \`done\` item fails validation, reopen it or flag the discrepancy explicitly.
   - **Do not silently rewrite code to fix failures** unless the user asked you to validate and fix; report the findings and ask whether they want you to fix them (or hand off to \`build\`).
5. **Report and notify the validation verdict.**
   - Lead with an overall verdict: **Passed**, **Passed with caveats** (e.g., manual checks remaining), or **Failed**.
   - List each validation check with its status and evidence (command/output or artifact checked), any manual checks needed from the user, and any follow-up items recorded in the noggin.
   - Post a \`noggin_notify\` card on the target item with the verdict in \`summary\` and check results in \`body\` \u2014 offering wrap-up if still open when passed, or \`Fix failures\` (\`reply\`) vs. \`Keep open\` when failed.`;
var EXPLAIN_BODY = `Provide a brief, scannable explanation (10\u201340 lines) of a target noggin item and its subtree.

## Steps

1. **Identify and inspect the target item and its subtree.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withNotes: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withNotes: true\`. If the target is ambiguous, ask which item they want explained.
2. **Pull only the extra context needed.**
   - Use the item's parent context, prerequisites, notes, and attachments to understand why it exists and how it fits in.
   - Glance at attached or directly referenced workspace files only when needed to clarify what the item is about \u2014 avoid an exhaustive codebase dive.
3. **Write a concise explanation (10\u201340 lines).**
   - Aim for **10\u201340 lines** total (shorter for a simple leaf item, closer to 40 lines for a rich subtree). Synthesize rather than dumping the raw tree or note log:
     - **What & why**: 1\u20133 sentences on the goal and how it fits into its parent branch.
     - **Where it stands**: current state, what is done vs. in flight, and any open prerequisites, blockers, or pauses.
     - **Key parts & decisions**: a few short bullets covering major child areas and important decisions or constraints from notes/attachments (omit if there are none).
     - **Next up**: 1\u20133 concrete next steps or open questions.
   - Reference items by outline path and title rather than raw internal keys unless asked.
   - **Read-only**: do not modify the noggin or edit workspace files.
4. **Notify in the noggin.** Call \`noggin_notify\` on the target item with the 1-line takeaway in \`summary\` and the explanation in \`body\`.`;
var CLOSE_BODY = `Review a target noggin item and its subtree to help close it out cleanly \u2014 checking for forgotten work, confirming what happened matches what was described, and applying the appropriate status changes.

## Steps

1. **Identify and inspect the target item and full subtree.**
   - If the user gave an item key, call \`noggin_show\` with \`key\`, \`withDescendants: true\`, and \`withHistory: true\`.
   - If the user gave an outline path or title (or omitted the target), call \`noggin_show\` (excluding \`archived\`) to locate the item, then inspect it with \`withDescendants: true\` and \`withHistory: true\`. Keep \`done\` children visible so completed work is reviewed too. If the target is ambiguous, ask which item they want closed out.
   - Review every child, prerequisite, note, and attachment in the slice.
2. **Check for forgotten or pending work.**
   - Inspect all still-open children (\`draft\`, \`ready\`, \`in_progress\`, \`waiting\`, \`paused\`), open prerequisites, deferred follow-ups or open questions mentioned in notes, and any loose ends in the workspace (e.g., uncommitted changes, TODOs, missing docs/tests, or referenced artifacts).
   - Distinguish **blocking gaps** (core parts of the item that were missed or left unfinished) from **separable follow-ups** (nice-to-haves or distinct future tasks that can be split out or deferred so this item can close).
3. **Confirm what was described is what actually happened.**
   - Spot-check the actual workspace artifacts, code, docs, tests, or linked outputs referenced by the item and its notes to confirm the delivered result matches the title, intent, and recorded decisions rather than relying on status labels alone.
   - Note any scope changes, partial completions, or child items that were superseded or dropped rather than completed.
4. **Apply appropriate status changes.**
   - **Nominal closeout**: when the item and its children are verified complete with no open judgment calls, mark completed children and the target item \`done\` via \`noggin_done\`, adding a concise closing note only when the outcome, evidence, or scope shift isn't obvious from the title.
   - **Gaps or judgment calls**: when work appears unfinished, superseded, or ambiguous (e.g., whether to finish a leftover child, split out a follow-up item, pause/archive a dropped item, or close with caveats), do not force-close incomplete or ambiguous items \u2014 present your findings and recommended status changes and post a \`noggin_notify\` card on the target item with concrete \`reply\` choices so the user can confirm.
   - Never delete items with notes or children without asking the user first; prefer \`done\` (with a clarifying note), \`paused\`, or \`archived\` when appropriate.
5. **Report and notify the closeout summary.**
   - Summarize what was confirmed (with concrete evidence), which items were marked \`done\` or updated, and any remaining open, deferred, or split-out items, and post a \`noggin_notify\` card on the target item with the closeout outcome.`;
var BUILTIN_SKILLS = Object.freeze([
  Object.freeze({
    name: "status",
    description: "Summarize recent completions, active work, blockers, and next steps from the noggin (or a branch) as a Markdown status report.",
    scope: "both",
    layer: "builtin",
    body: STATUS_BODY
  }),
  Object.freeze({
    name: "plan",
    description: "Review existing context and partial plans for a noggin item, fill in gaps with the user, and build out the plan in the noggin.",
    scope: "item",
    appliesTo: { status: ["draft", "pending", "in_progress"], archived: false },
    layer: "builtin",
    body: PLAN_BODY
  }),
  Object.freeze({
    name: "build",
    description: "Implement a noggin item (and its subtree), verifying plan readiness first and keeping noggin status and notes current as you build.",
    scope: "item",
    appliesTo: { status: ["pending", "in_progress"], waiting: false, paused: false, archived: false },
    layer: "builtin",
    body: BUILD_BODY
  }),
  Object.freeze({
    name: "validate",
    description: "Validate a noggin item and its subtree against existing validation steps or derived checks, and record concrete outcomes in the noggin.",
    scope: "item",
    appliesTo: { status: ["in_progress", "done"], archived: false },
    layer: "builtin",
    body: VALIDATE_BODY
  }),
  Object.freeze({
    name: "close",
    description: "Review an item and its subtree for closeout \u2014 checking for forgotten work, confirming outcomes match what was described, and applying the right status updates.",
    scope: "item",
    appliesTo: { status: ["pending", "in_progress"], archived: false },
    layer: "builtin",
    body: CLOSE_BODY
  }),
  Object.freeze({
    name: "explain",
    description: "Explain a noggin item and its subtree concisely (10\u201340 lines), summarizing intent, current state, key details, and next steps.",
    scope: "item",
    layer: "builtin",
    body: EXPLAIN_BODY
  })
]);
function normalizeLookupName(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/^\/+/, "").replace(/^noggin:/i, "").toLowerCase();
}
function toResolved(raw, layer) {
  if (!raw || typeof raw !== "object") return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const description = typeof raw.description === "string" ? raw.description.trim() : "";
  const body = typeof raw.body === "string" ? raw.body.trim() : "";
  const scope = SKILL_SCOPES.includes(raw.scope) ? raw.scope : "noggin";
  if (!name || !body) return null;
  let appliesTo;
  if (scope !== "noggin") {
    try {
      appliesTo = normalizeSkillAppliesTo(raw.appliesTo);
    } catch {
    }
  }
  return Object.freeze({ name, description, scope, ...appliesTo ? { appliesTo } : {}, body, layer });
}
function resolveSkills({ nogginSkills = [], userSkills = [] } = {}) {
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  const layers = [
    ["noggin", nogginSkills],
    ["user", userSkills],
    ["builtin", BUILTIN_SKILLS]
  ];
  for (const [layer, list] of layers) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const resolved = layer === "builtin" ? entry : toResolved(entry, layer);
      if (!resolved) continue;
      const key = resolved.name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(resolved);
    }
  }
  return out;
}
function findSkill(name, skillsOrSources) {
  const needle = normalizeLookupName(name);
  if (!needle) return void 0;
  const skills = Array.isArray(skillsOrSources) ? skillsOrSources : resolveSkills(skillsOrSources);
  return skills.find((s) => s.name.toLowerCase() === needle);
}
function formatSkillScope(scope) {
  if (scope === "both") return "noggin & item";
  if (scope === "item") return "item";
  return "noggin";
}
function formatSkillReach(skill) {
  const appliesTo = formatSkillAppliesTo(skill.appliesTo);
  return `${formatSkillScope(skill.scope)}${appliesTo ? `; applies to: ${appliesTo}` : ""}`;
}
function formatSkillMarkdown(skill) {
  const meta2 = [
    `# Noggin skill: ${skill.name}`,
    `Layer: ${skill.layer} | Scope: ${formatSkillReach(skill)}`
  ];
  if (skill.description) meta2.push(skill.description);
  return `${meta2.join("\n")}

${skill.body}`;
}

// engine/noggin-api.mjs
function randomBytesHex(n) {
  const gc = globalThis.crypto;
  if (gc && typeof gc.getRandomValues === "function") {
    const buf = new Uint8Array(n);
    gc.getRandomValues(buf);
    let s = "";
    for (let i = 0; i < n; i++) s += buf[i].toString(16).padStart(2, "0");
    return s;
  }
  throw new Error("randomBytesHex: globalThis.crypto.getRandomValues is unavailable. Node 20+ or a modern browser is required.");
}
var SCHEMA_VERSION = 1;
var RESPONSE_ENVELOPE_VERSION = 3;
var STATUSES = ["draft", "pending", "in_progress", "done"];
var ITEM_STATES = ["draft", "ready", "waiting", "in_progress", "paused", "done", "archived"];
var HISTORY_KINDS = /* @__PURE__ */ new Set([
  "created",
  "note",
  "description",
  "status",
  "paused",
  "archived",
  "renamed",
  "moved",
  "prerequisites",
  "attachments",
  "linked",
  "unlinked",
  "deleted",
  "restored"
]);
function isDone(item) {
  return !!item && item.status === "done";
}
function isArchived(item) {
  return !!item && item.archived === true;
}
var NogginError = class extends Error {
  /**
   * @param {string} message
   * @param {{ code?: string, exitCode?: number, data?: Record<string, unknown> }} [opts]
   */
  constructor(message, opts = {}) {
    super(message);
    this.name = "NogginError";
    this.code = opts.code || "noggin-error";
    this.exitCode = typeof opts.exitCode === "number" ? opts.exitCode : 2;
    this.data = Object.freeze(opts.data ? { ...opts.data } : {});
  }
};
function usage(code, message, data) {
  throw new NogginError(message, { code, exitCode: 2, data });
}
function runtime(code, message, data) {
  throw new NogginError(message, { code, exitCode: 1, data });
}
function nowIso(ctx) {
  const n = ctx && ctx.now;
  const d = typeof n === "function" ? n() : n || /* @__PURE__ */ new Date();
  return d.toISOString();
}
function newKey(ctx) {
  if (ctx && typeof ctx.newKey === "function") return ctx.newKey();
  const d = /* @__PURE__ */ new Date();
  const pad = (n, w = 2) => String(n).padStart(w, "0");
  const slug = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}-${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
  const hex = randomBytesHex(3);
  return `i-${slug}-${hex}`;
}
var COLLABORATOR_COLOR_COUNT = 6;
var COLLABORATOR_ICONS = Object.freeze([
  // Identity & AI
  "bot",
  "person",
  "team",
  "sparkle",
  "wand",
  "bolt",
  "chip",
  "bulb",
  // Code, Debug & Quality
  "code",
  "terminal",
  "bug",
  "flask",
  "tools",
  "gear",
  "layers",
  "package",
  // Research, Planning & Docs
  "telescope",
  "compass",
  "map",
  "target",
  "book",
  "notebook",
  "chat",
  "search",
  // Systems, Data & Security
  "database",
  "server",
  "cloud",
  "globe",
  "shield",
  "key",
  "pulse",
  "graph",
  // Ship, Design & Extras
  "rocket",
  "flame",
  "palette",
  "browser",
  "megaphone",
  "star",
  "heart",
  "coffee"
]);
var COLLABORATOR_ICON_SET = new Set(COLLABORATOR_ICONS);
var EMPTY_COLLABORATORS = Object.freeze([]);
var EMPTY_DELETED = Object.freeze([]);
function nextCollaboratorColor(collaborators) {
  const active = collaborators.filter((c) => !c.archived && c.color !== null);
  const used = new Set(active.map((c) => c.color));
  for (let i = 0; i < COLLABORATOR_COLOR_COUNT; i++) {
    if (!used.has(i)) return i;
  }
  return active.length % COLLABORATOR_COLOR_COUNT;
}
function defaultCollaboratorColor(id, others) {
  return id === LEGACY_PERSON_ID ? null : nextCollaboratorColor(others);
}
function cleanCollaboratorName(value) {
  if (typeof value !== "string") return void 0;
  const cleaned = value.replace(/[\r\n]+/g, " ").trim();
  return cleaned || void 0;
}
function normalizeCollaborator(entry) {
  if (!entry || typeof entry !== "object") usage("invalid-document", "collaborator entry must be an object");
  if (typeof entry.id !== "string" || !entry.id.trim()) usage("invalid-document", "collaborator id must be a non-empty string");
  if (entry.color !== null && (!Number.isInteger(entry.color) || entry.color < 0)) {
    usage("invalid-document", "collaborator color must be a non-negative integer or null", { id: entry.id });
  }
  if (entry.icon !== void 0 && typeof entry.icon !== "string") {
    usage("invalid-document", "collaborator icon must be a string when present", { id: entry.id });
  }
  if (entry.name !== void 0 && typeof entry.name !== "string") {
    usage("invalid-document", "collaborator name must be a string when present", { id: entry.id });
  }
  if (entry.archived !== void 0 && typeof entry.archived !== "boolean") {
    usage("invalid-document", "collaborator archived must be a boolean when present", { id: entry.id });
  }
  const name = cleanCollaboratorName(entry.name);
  const icon = typeof entry.icon === "string" && COLLABORATOR_ICON_SET.has(entry.icon) ? entry.icon : void 0;
  return {
    id: entry.id,
    ...name ? { name } : {},
    color: entry.color,
    ...icon ? { icon } : {},
    ...entry.archived === true ? { archived: true } : {}
  };
}
var RFC3339_DATE_TIME = /^\d{4}-\d{2}-\d{2}[Tt]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[Zz]|[+-]\d{2}:\d{2})$/;
function normalizeTimestamp(raw, code, label) {
  const timestamp = raw instanceof Date ? raw.toISOString() : raw;
  if (typeof timestamp !== "string" || !RFC3339_DATE_TIME.test(timestamp)) {
    usage(code, `${label} timestamp must be an RFC 3339 date-time`, { timestamp: timestamp == null ? null : String(timestamp) });
  }
  return timestamp;
}
function normalizeKeyList(raw, field) {
  if (raw === void 0) return void 0;
  if (!Array.isArray(raw) || !raw.every((k) => typeof k === "string" && k)) {
    usage("invalid-history", `history ${field} must be a list of item keys`);
  }
  return raw.length > 0 ? [...raw] : void 0;
}
function normalizeParentKey(raw, field) {
  if (raw === null || raw === void 0) return null;
  if (typeof raw !== "string" || !raw) {
    usage("invalid-history", `history ${field} must be an item key or null`);
  }
  return raw;
}
function normalizePosition(raw, field) {
  if (raw === void 0) return void 0;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1) {
    usage("invalid-history", `history ${field} must be a positive integer`);
  }
  return raw;
}
function normalizeHistoryEntry(entry) {
  if (!entry || typeof entry !== "object") usage("invalid-history", "invalid history entry");
  const timestamp = normalizeTimestamp(entry.timestamp, "invalid-history", "history entry");
  const kind = entry.kind;
  if (typeof kind !== "string" || !HISTORY_KINDS.has(kind)) {
    usage("invalid-history", `unknown history kind: ${String(kind)}`, { kind: kind == null ? null : String(kind) });
  }
  const by = typeof entry.by === "string" && entry.by.trim() ? entry.by.trim() : void 0;
  const base = { timestamp, ...by ? { by } : {}, kind };
  switch (kind) {
    case "created":
    case "description":
    case "deleted":
    case "restored":
      return base;
    case "note":
      if (entry.text === void 0) usage("invalid-history", "note history entry requires text");
      return { ...base, text: String(entry.text) };
    case "status": {
      if (!STATUSES.includes(entry.to)) usage("invalid-history", "status history entry requires valid `to` status");
      if (entry.from !== void 0 && !STATUSES.includes(entry.from)) {
        usage("invalid-history", "status history entry has invalid `from` status");
      }
      return { ...base, ...entry.from !== void 0 ? { from: entry.from } : {}, to: entry.to };
    }
    case "paused":
      if (typeof entry.paused !== "boolean") usage("invalid-history", "paused history entry requires boolean `paused`");
      return { ...base, paused: entry.paused };
    case "archived":
      if (typeof entry.archived !== "boolean") usage("invalid-history", "archived history entry requires boolean `archived`");
      return { ...base, archived: entry.archived };
    case "renamed":
      if (typeof entry.from !== "string" || typeof entry.to !== "string") {
        usage("invalid-history", "renamed history entry requires string `from` and `to`");
      }
      return { ...base, from: entry.from, to: entry.to };
    case "moved": {
      const fromParentKey = normalizeParentKey(entry.fromParentKey, "fromParentKey");
      const toParentKey = normalizeParentKey(entry.toParentKey, "toParentKey");
      const fromPosition = normalizePosition(entry.fromPosition, "fromPosition");
      const toPosition = normalizePosition(entry.toPosition, "toPosition");
      return {
        ...base,
        fromParentKey,
        toParentKey,
        ...fromPosition !== void 0 ? { fromPosition } : {},
        ...toPosition !== void 0 ? { toPosition } : {}
      };
    }
    case "prerequisites": {
      const added = normalizeKeyList(entry.added, "added");
      const removed = normalizeKeyList(entry.removed, "removed");
      return {
        ...base,
        ...added ? { added } : {},
        ...removed ? { removed } : {}
      };
    }
    case "attachments": {
      const added = normalizeKeyList(entry.added, "added");
      const removed = normalizeKeyList(entry.removed, "removed");
      return {
        ...base,
        ...added ? { added } : {},
        ...removed ? { removed } : {}
      };
    }
    case "linked":
    case "unlinked":
      return { ...base, parentKey: normalizeParentKey(entry.parentKey, "parentKey") };
    default:
      usage("invalid-history", `unknown history kind: ${String(kind)}`);
  }
}
function liftLegacyNote(note) {
  if (!note || typeof note !== "object" || note.text === void 0) {
    usage("invalid-history", "invalid legacy note object");
  }
  const timestamp = normalizeTimestamp(note.timestamp, "invalid-history", "legacy note");
  const text = String(note.text);
  switch (text.trim().toLowerCase()) {
    case "closed":
      return { timestamp, kind: "status", to: "done" };
    case "started":
      return { timestamp, kind: "status", to: "in_progress" };
    case "not started":
      return { timestamp, kind: "status", to: "pending" };
    case "reopened":
      return { timestamp, kind: "status", from: "done", to: "pending" };
    case "paused":
      return { timestamp, kind: "paused", paused: true };
    case "resumed":
      return { timestamp, kind: "paused", paused: false };
    case "restored":
      return { timestamp, kind: "restored" };
    default:
      return { timestamp, kind: "note", text };
  }
}
function normalizeItemHistory(item, fail = (msg, data) => usage("invalid-document", msg, data)) {
  if (Array.isArray(item.history)) {
    item.history = item.history.map(normalizeHistoryEntry);
    if ("notes" in item) delete item.notes;
    return item.history;
  }
  if (Array.isArray(item.notes)) {
    item.history = item.notes.map(liftLegacyNote);
    delete item.notes;
    return item.history;
  }
  fail("item history must be an array", { key: item?.key });
}
function normalizeAttachment(raw, code, data) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    usage(code, "attachment must be an object with a target", data);
  }
  if (typeof raw.target !== "string") {
    usage(code, "attachment target must be a non-empty string", data);
  }
  const target = raw.target.trim();
  if (!target || LINE_BREAK.test(target)) {
    usage(code, "attachment target must be a non-empty single-line string", data);
  }
  let label;
  if (raw.label !== void 0) {
    if (typeof raw.label !== "string") {
      usage(code, "attachment label must be a string when present", data);
    }
    const trimmed = raw.label.trim();
    if (LINE_BREAK.test(trimmed)) {
      usage(code, "attachment label must be one line", data);
    }
    if (trimmed) label = trimmed;
  }
  return label !== void 0 ? { target, label } : { target };
}
function normalizeDescription(raw, code = "invalid-document", data = {}) {
  if (raw === void 0 || raw === null) return void 0;
  if (typeof raw !== "string") usage(code, "item description must be a string", data);
  const cleaned = raw.replace(/\r\n?/g, "\n").trim();
  return cleaned || void 0;
}
function normalizeAttachmentsList(raw, key) {
  if (!Array.isArray(raw)) {
    usage("invalid-document", "item attachments must be an array", { key });
  }
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of raw) {
    const normalized = normalizeAttachment(entry, "invalid-document", { key });
    if (seen.has(normalized.target)) {
      usage("invalid-document", "duplicate attachment target", { key, target: normalized.target });
    }
    seen.add(normalized.target);
    out.push(normalized);
  }
  return out;
}
function attachmentsOf(item) {
  return item && !isLinkEntry(item) && Array.isArray(item.attachments) ? item.attachments : [];
}
function cloneAttachments(list) {
  return (list || []).map((a) => a.label !== void 0 ? { target: a.target, label: a.label } : { target: a.target });
}
function attachmentsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i].target !== bl[i].target) return false;
    if ((al[i].label ?? void 0) !== (bl[i].label ?? void 0)) return false;
  }
  return true;
}
var EMPTY_SKILLS = Object.freeze([]);
function normalizeSkillEntry(raw, code, data, opts) {
  try {
    return normalizeSkill(raw, opts);
  } catch (err) {
    usage(code, err instanceof Error ? err.message : String(err), data);
  }
}
function normalizeSkillsList(raw) {
  if (!Array.isArray(raw)) {
    usage("invalid-document", "document skills must be an array");
  }
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const entry of raw) {
    const normalized = normalizeSkillEntry(entry, "invalid-document");
    const key = normalized.name.toLowerCase();
    if (seen.has(key)) {
      usage("invalid-document", "duplicate skill name", { name: normalized.name });
    }
    seen.add(key);
    out.push(normalized);
  }
  return out;
}
function normalizeDocument(doc) {
  doc.schemaVersion = SCHEMA_VERSION;
  if ("active" in doc) delete doc.active;
  if (doc.title !== void 0) {
    if (typeof doc.title !== "string") usage("invalid-document", "document title must be a string");
    const trimmed = doc.title.trim();
    if (!trimmed) delete doc.title;
    else {
      if (LINE_BREAK.test(trimmed)) usage("invalid-document", "document title must be one line");
      doc.title = trimmed;
    }
  }
  if (doc.instructions !== void 0) {
    if (typeof doc.instructions !== "string") usage("invalid-document", "document instructions must be a string");
    if (!doc.instructions) delete doc.instructions;
  }
  if (doc.skills !== void 0) {
    const normalized = normalizeSkillsList(doc.skills);
    if (normalized.length === 0) delete doc.skills;
    else doc.skills = normalized;
  }
  if (doc.collaborators !== void 0) {
    if (!Array.isArray(doc.collaborators)) usage("invalid-document", "document collaborators must be an array");
    if (doc.collaborators.length === 0) delete doc.collaborators;
    else doc.collaborators = doc.collaborators.map(normalizeCollaborator);
  }
  if (doc.deleted !== void 0) {
    if (!Array.isArray(doc.deleted)) usage("invalid-document", "document deleted must be an array");
    if (doc.deleted.length === 0) delete doc.deleted;
    else {
      for (const f of doc.deleted) {
        if (!f || typeof f !== "object" || isLinkEntry(f)) {
          usage("invalid-document", "deleted entries must be items", { key: f?.key });
        }
        normalizeItemHistory(f);
        if (f.paused === false) delete f.paused;
        if (f.archived === false) delete f.archived;
        if (f.after !== void 0) {
          if (!Array.isArray(f.after) || !f.after.every((k) => typeof k === "string" && k)) {
            usage("invalid-document", "item after must be a list of item keys", { key: f.key });
          }
          if (f.after.length === 0) delete f.after;
        }
        if (f.attachments !== void 0) {
          const normalized = normalizeAttachmentsList(f.attachments, f.key);
          if (normalized.length === 0) delete f.attachments;
          else f.attachments = normalized;
        }
        if (f.description !== void 0) {
          const normalized = normalizeDescription(f.description, "invalid-document", { key: f.key });
          if (normalized === void 0) delete f.description;
          else f.description = normalized;
        }
      }
    }
  }
  for (const f of doc.items) {
    if (isLinkEntry(f)) {
      assertLinkShape(f, (message, data) => usage("invalid-document", message, data));
      continue;
    }
    normalizeItemHistory(f);
    if ("done" in f) {
      if (f.status === void 0) f.status = f.done === true ? "done" : "pending";
      delete f.done;
    }
    if (f.paused === false) delete f.paused;
    if (f.archived === false) delete f.archived;
    if (f.after !== void 0) {
      if (!Array.isArray(f.after) || !f.after.every((k) => typeof k === "string" && k)) {
        usage("invalid-document", "item after must be a list of item keys", { key: f.key });
      }
      if (f.after.length === 0) delete f.after;
    }
    if (f.attachments !== void 0) {
      const normalized = normalizeAttachmentsList(f.attachments, f.key);
      if (normalized.length === 0) delete f.attachments;
      else f.attachments = normalized;
    }
    if (f.description !== void 0) {
      const normalized = normalizeDescription(f.description, "invalid-document", { key: f.key });
      if (normalized === void 0) delete f.description;
      else f.description = normalized;
    }
    if ("closedAt" in f) delete f.closedAt;
    if ("pushedAt" in f) delete f.pushedAt;
  }
  return doc;
}
function assertLinkShape(entry, fail) {
  if (!entry.linkTo) fail("link entry missing linkTo", { key: entry.key });
  for (const field of ["title", "description", "status", "paused", "archived", "history", "notes", "after", "attachments", "createdBy", "lastChangedBy", "lastChangedAt"]) {
    if (field in entry) fail(`link entries carry no ${field}`, { key: entry.key });
  }
}
function validateDocument(doc) {
  if (!doc || !Array.isArray(doc.items)) {
    usage("invalid-document", "document items must be an array");
  }
  if (doc.title !== void 0) {
    if (typeof doc.title !== "string") usage("invalid-document", "document title must be a string");
    if (LINE_BREAK.test(doc.title)) usage("invalid-document", "document title must be one line");
  }
  if (doc.instructions !== void 0 && typeof doc.instructions !== "string") {
    usage("invalid-document", "document instructions must be a string");
  }
  if (doc.skills !== void 0) {
    normalizeSkillsList(doc.skills);
  }
  if (doc.collaborators !== void 0) {
    if (!Array.isArray(doc.collaborators)) {
      usage("invalid-document", "document collaborators must be an array");
    }
    const seenIds = /* @__PURE__ */ new Set();
    for (const c of doc.collaborators) {
      const normalized = normalizeCollaborator(c);
      if (seenIds.has(normalized.id)) {
        usage("invalid-document", "duplicate collaborator id", { id: normalized.id });
      }
      seenIds.add(normalized.id);
    }
  }
  const byKey = /* @__PURE__ */ new Map();
  for (const f of doc.items) {
    if (!f.key) usage("invalid-document", "item missing key");
    if (!KEY_PATTERN.test(f.key)) usage("invalid-document", "item key must start with a lowercase letter and use lowercase kebab-case", { key: f.key });
    if (byKey.has(f.key)) usage("invalid-document", "duplicate item key", { key: f.key });
    byKey.set(f.key, f);
  }
  const keys = byKey;
  if (doc.deleted !== void 0) {
    if (!Array.isArray(doc.deleted)) {
      usage("invalid-document", "document deleted must be an array");
    }
    const deletedKeys = /* @__PURE__ */ new Set();
    for (const f of doc.deleted) {
      if (!f || typeof f !== "object" || isLinkEntry(f)) {
        usage("invalid-document", "deleted entries must be items", { key: f?.key });
      }
      if (!f.key) usage("invalid-document", "deleted item missing key");
      if (!KEY_PATTERN.test(f.key)) usage("invalid-document", "item key must start with a lowercase letter and use lowercase kebab-case", { key: f.key });
      if (deletedKeys.has(f.key) || byKey.has(f.key)) {
        usage("invalid-document", "duplicate item key", { key: f.key });
      }
      deletedKeys.add(f.key);
    }
  }
  for (const f of doc.items) {
    if (f.parentKey != null && !keys.has(f.parentKey)) {
      usage("invalid-document", `item references unknown parent`, { key: f.key, parentKey: f.parentKey });
    }
    if (f.parentKey != null && isLinkEntry(byKey.get(f.parentKey))) {
      usage("invalid-document", "entries cannot be placed under a link", { key: f.key, parentKey: f.parentKey });
    }
    if (isLinkEntry(f)) {
      const target = byKey.get(f.linkTo);
      if (!target) usage("invalid-document", "link references unknown item", { key: f.key });
      if (isLinkEntry(target)) usage("invalid-document", "link must point at an item, not another link", { key: f.key });
      continue;
    }
    if (typeof f.title === "string" && LINE_BREAK.test(f.title)) {
      usage("invalid-document", "item title must be one line", { key: f.key });
    }
    if (!STATUSES.includes(f.status)) {
      usage("invalid-document", "item status must be draft, pending, in_progress, or done", { key: f.key });
    }
    if (f.paused !== void 0 && f.paused !== true) {
      usage("invalid-document", "item paused must be true when present", { key: f.key });
    }
    if (f.archived !== void 0 && f.archived !== true) {
      usage("invalid-document", "item archived must be true when present", { key: f.key });
    }
    for (const field of ["lastChangedBy", "lastChangedAt"]) {
      if (f[field] !== void 0 && (typeof f[field] !== "string" || !f[field])) {
        usage("invalid-document", `item ${field} must be a non-empty string when present`, { key: f.key });
      }
    }
    if (f.after !== void 0) {
      if (!Array.isArray(f.after)) usage("invalid-document", "item after must be a list of item keys", { key: f.key });
      const seen = /* @__PURE__ */ new Set();
      for (const k of f.after) {
        const pre = byKey.get(k);
        if (!pre) usage("invalid-document", "prerequisite references unknown item", { key: f.key, prerequisite: k });
        if (isLinkEntry(pre)) usage("invalid-document", "prerequisite must be an item, not a link", { key: f.key, prerequisite: k });
        if (k === f.key) usage("invalid-document", "item cannot be its own prerequisite", { key: f.key });
        if (seen.has(k)) usage("invalid-document", "duplicate prerequisite", { key: f.key, prerequisite: k });
        seen.add(k);
      }
    }
    if (f.attachments !== void 0) {
      normalizeAttachmentsList(f.attachments, f.key);
    }
    if (f.description !== void 0) {
      if (typeof f.description !== "string" || !f.description.trim()) {
        usage("invalid-document", "item description must be a non-empty string when present", { key: f.key });
      }
    }
  }
  const limit = doc.items.length + 1;
  for (const f of doc.items) {
    let n = f;
    let steps = 0;
    while (n.parentKey != null) {
      if (++steps > limit) {
        usage("invalid-document", `parent chain cycle`, { key: f.key });
      }
      n = doc.items.find((x) => x.key === n.parentKey);
      if (!n) break;
    }
  }
  const linkLoop = findLinkLoop(doc.items);
  if (linkLoop) {
    usage("invalid-document", "link puts an item inside itself", { key: linkLoop.key });
  }
  const prerequisiteLoop = findPrerequisiteLoop(doc.items);
  if (prerequisiteLoop) {
    usage("invalid-document", "item waits on itself through its prerequisites", { key: prerequisiteLoop });
  }
}
function isLinkEntry(entry) {
  return !!entry && typeof entry.linkTo === "string";
}
var LEGACY_PERSON_ID = "user";
function itemOf(items, entry) {
  return isLinkEntry(entry) ? findByKey(items, entry.linkTo) : entry;
}
function findLinkLoop(items, firstKey) {
  const kidsOf = /* @__PURE__ */ new Map();
  for (const f of items) {
    const parentKey = f.parentKey ?? null;
    if (!kidsOf.has(parentKey)) kidsOf.set(parentKey, []);
    kidsOf.get(parentKey).push(f);
  }
  const shownInside = (startKey, goalKey) => {
    const seen = /* @__PURE__ */ new Set();
    const stack = [startKey];
    while (stack.length) {
      const key = stack.pop();
      if (key === goalKey) return true;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const kid of kidsOf.get(key) ?? []) stack.push(isLinkEntry(kid) ? kid.linkTo : kid.key);
    }
    return false;
  };
  const links = items.filter((f) => isLinkEntry(f) && f.parentKey != null);
  if (firstKey) links.sort((a, b) => Number(b.key === firstKey) - Number(a.key === firstKey));
  return links.find((l) => shownInside(l.linkTo, l.parentKey)) ?? null;
}
function findByKey(items, key) {
  if (!key) return null;
  return items.find((f) => f.key === key) || null;
}
function afterKeysOf(item) {
  return item && !isLinkEntry(item) && Array.isArray(item.after) ? item.after : [];
}
function findPrerequisiteLoop(items) {
  const afterOf = /* @__PURE__ */ new Map();
  for (const f of items) {
    const after = afterKeysOf(f);
    if (after.length) afterOf.set(f.key, after);
  }
  const state = /* @__PURE__ */ new Map();
  for (const start of afterOf.keys()) {
    if (state.has(start)) continue;
    state.set(start, 1);
    const stack = [{ key: start, next: 0 }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const k = (afterOf.get(top.key) ?? [])[top.next++];
      if (k === void 0) {
        state.set(top.key, 2);
        stack.pop();
        continue;
      }
      if (state.get(k) === 1) return k;
      if (!state.has(k)) {
        state.set(k, 1);
        stack.push({ key: k, next: 0 });
      }
    }
  }
  return null;
}
function waitsOn(items, fromKey, goalKey) {
  const seen = /* @__PURE__ */ new Set();
  const stack = [...afterKeysOf(findByKey(items, fromKey))];
  while (stack.length) {
    const k = stack.pop();
    if (k === goalKey) return true;
    if (seen.has(k)) continue;
    seen.add(k);
    stack.push(...afterKeysOf(findByKey(items, k)));
  }
  return false;
}
function prerequisitesOf(items, item) {
  return afterKeysOf(item).map((k) => findByKey(items, k)).filter(Boolean);
}
function isWaiting(items, item) {
  return !!item && !isDone(item) && prerequisitesOf(items, item).some((p) => !isDone(p));
}
function _childrenOf(items, parentKey) {
  return items.filter((f) => f.parentKey === parentKey);
}
function positionOf(items, item) {
  if (!item) return null;
  const siblings = _childrenOf(items, item.parentKey);
  const index = siblings.findIndex((s) => s.key === item.key);
  return index >= 0 ? index + 1 : null;
}
function _pathOf(items, item) {
  if (!item) return null;
  const parts = [];
  let f = item;
  while (f) {
    const position = positionOf(items, f);
    if (!position) return null;
    parts.unshift(String(position));
    f = f.parentKey ? findByKey(items, f.parentKey) : null;
  }
  return parts.join(".");
}
function ancestorsOf(items, item) {
  const chain = [];
  let f = item;
  while (f && f.parentKey) {
    const p = findByKey(items, f.parentKey);
    if (!p) break;
    chain.unshift(p);
    f = p;
  }
  return chain;
}
var KEY_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
var BATCH_REF_PATTERN = /^%[a-zA-Z0-9][a-zA-Z0-9_-]*$/;
var LINE_BREAK = /[\r\n]/;
var OUTLINE_PATH = /^\d+(?:\.\d+)*\.?$/;
function walkPath(items, segPath, originalForError) {
  const segments = segPath.split(".");
  let current = null;
  for (const seg of segments) {
    const position = Number(seg);
    if (position < 1) {
      return { ok: false, error: `path '${originalForError}': segment '${seg}' is not a 1-based position` };
    }
    const parentKey = current ? itemOf(items, current).key : null;
    const match = _childrenOf(items, parentKey)[position - 1];
    if (!match) {
      const where = current ? `under '${_pathOf(items, current)}'` : "at the top level";
      return { ok: false, error: `path not found: ${originalForError} (no position ${position} ${where})` };
    }
    current = match;
  }
  return { ok: true, item: current };
}
function tryResolveDetailed(store, p) {
  if (typeof p !== "string") {
    return { ok: false, error: `path must be a string (got ${p === null ? "null" : typeof p})` };
  }
  const s = p.trim();
  if (!s) return { ok: false, error: "path: empty path" };
  if (OUTLINE_PATH.test(s)) {
    return walkPath(store.items, s.endsWith(".") ? s.slice(0, -1) : s, s);
  }
  if (/^[\d./+-]+$/.test(s)) {
    return { ok: false, error: `path '${s}' is not valid: paths are outline numbers like 1.2` };
  }
  const item = findByKey(store.items, s);
  if (!item) return { ok: false, error: `no item with key '${s}'` };
  return { ok: true, item };
}
function resolvePath(store, p) {
  const r = tryResolveDetailed(store, p);
  if (r.ok) return r.item;
  runtime("path-not-found", r.error, { path: String(p), detail: r.error });
}
function tryResolvePath(store, p) {
  const r = tryResolveDetailed(store, p);
  return r.ok ? r.item : null;
}
function pathOf(store, item) {
  return _pathOf(store.items, item);
}
function isDescendant(items, candidate, root) {
  if (!candidate || !root) return false;
  let node = candidate;
  while (node && node.parentKey) {
    if (node.parentKey === root.key) return true;
    node = findByKey(items, node.parentKey);
  }
  return false;
}
function countOpenDescendants(items, root) {
  let n = 0;
  const stack = _childrenOf(items, root.key);
  while (stack.length) {
    const f = stack.pop();
    const target = itemOf(items, f);
    if (!isDone(target) && !isArchived(target)) n++;
    for (const c of _childrenOf(items, f.key)) stack.push(c);
  }
  return n;
}
function collectDescendants(items, root) {
  const out = [];
  const stack = [..._childrenOf(items, root.key)];
  while (stack.length) {
    const f = stack.pop();
    out.push(f);
    for (const c of _childrenOf(items, f.key)) stack.push(c);
  }
  return out;
}
function toPublicItem(items, f) {
  if (isLinkEntry(f)) {
    const target = findByKey(items, f.linkTo);
    return {
      key: f.key,
      parentKey: f.parentKey || null,
      path: _pathOf(items, f),
      position: positionOf(items, f),
      linkTo: f.linkTo,
      linkPath: _pathOf(items, target),
      title: target ? target.title : "",
      status: target ? target.status : "pending",
      ...target && target.paused ? { paused: true } : {},
      ...target && target.archived ? { archived: true } : {},
      waiting: isWaiting(items, target),
      createdAt: f.createdAt
    };
  }
  const after = afterKeysOf(f);
  const attachments = attachmentsOf(f);
  return {
    key: f.key,
    parentKey: f.parentKey || null,
    path: _pathOf(items, f),
    position: positionOf(items, f),
    title: f.title,
    ...typeof f.description === "string" && f.description ? { description: f.description } : {},
    status: f.status,
    ...f.paused ? { paused: true } : {},
    ...f.archived ? { archived: true } : {},
    waiting: isWaiting(items, f),
    ...createdOf(f),
    ...stampOf(f),
    history: Array.isArray(f.history) ? f.history.map(normalizeHistoryEntry) : [],
    ...after.length ? { after: [...after] } : {},
    ...attachments.length ? { attachments: cloneAttachments(attachments) } : {},
    prerequisites: prerequisitesOf(items, f).map((p) => ({
      key: p.key,
      path: _pathOf(items, p),
      title: p.title,
      status: p.status,
      ...p.paused ? { paused: true } : {},
      ...p.archived ? { archived: true } : {},
      waiting: isWaiting(items, p)
    }))
  };
}
function buildView(store, target, opts = {}) {
  if (!target) return null;
  const includeChildren = opts.includeChildren !== false;
  const withSiblings = opts.withSiblings === true;
  const withDescendants = opts.withDescendants === true;
  const lineage = [...ancestorsOf(store.items, target), target];
  const leaf = (item) => toPublicItem(store.items, item);
  function expanded(item) {
    if (isLinkEntry(item)) return leaf(item);
    return {
      ...toPublicItem(store.items, item),
      children: _childrenOf(store.items, item.key).map(expanded)
    };
  }
  let targetNode;
  if (!includeChildren || isLinkEntry(target)) {
    targetNode = leaf(target);
  } else if (withDescendants) {
    targetNode = expanded(target);
  } else {
    targetNode = {
      ...toPublicItem(store.items, target),
      children: _childrenOf(store.items, target.key).map(leaf)
    };
  }
  let level = _childrenOf(store.items, target.parentKey || null).map(
    (it) => it.key === target.key ? targetNode : leaf(it)
  );
  for (let i = lineage.length - 2; i >= 0; i--) {
    const ancestor = lineage[i];
    const isTargetParent = i === lineage.length - 2;
    let ancestorChildren;
    if (isTargetParent || !withSiblings) {
      ancestorChildren = level;
    } else {
      const nextSpineKey = level[0].key;
      ancestorChildren = _childrenOf(store.items, ancestor.key).map(
        (it) => it.key === nextSpineKey ? level[0] : leaf(it)
      );
    }
    level = [{
      ...toPublicItem(store.items, ancestor),
      children: ancestorChildren
    }];
  }
  return {
    targetKey: target.key,
    items: level
  };
}
function buildTreeView(store) {
  const expanded = (item) => isLinkEntry(item) ? toPublicItem(store.items, item) : { ...toPublicItem(store.items, item), children: _childrenOf(store.items, item.key).map(expanded) };
  return {
    targetKey: null,
    items: _childrenOf(store.items, null).map(expanded)
  };
}
var STATE_MARKS = Object.freeze({
  archived: "\u2339",
  done: "\u2713",
  paused: "\u29B7",
  in_progress: "\u25D1",
  draft: "\u25CC",
  waiting: "\u2296",
  ready: "\u25CB"
});
function itemStateOf(node) {
  if (node.archived) return "archived";
  if (node.status === "done") return "done";
  if (node.paused) return "paused";
  if (node.status === "in_progress") return "in_progress";
  if (node.status === "draft") return "draft";
  return node.waiting ? "waiting" : "ready";
}
function stateMarkOf(node) {
  return STATE_MARKS[itemStateOf(node)];
}
function textRow(node, depth) {
  const path6 = node.path ? `${node.path} ` : "";
  const key = node.linkTo ? `${node.key} \u2192 ${node.linkTo}` : node.key;
  return `${"  ".repeat(depth)}- ${path6}${stateMarkOf(node)} ${node.title ?? ""} [${key}]
`;
}
function formatHistoryHeader(entry) {
  const actor = entry.by ? ` (${entry.by})` : "";
  switch (entry.kind) {
    case "created":
      return `${entry.timestamp}${actor} created`;
    case "note":
      return `${entry.timestamp}${actor} note`;
    case "status":
      return `${entry.timestamp}${actor} status: ${entry.from ? `${entry.from} \u2192 ` : ""}${entry.to}`;
    case "paused":
      return `${entry.timestamp}${actor} ${entry.paused ? "paused" : "resumed"}`;
    case "archived":
      return `${entry.timestamp}${actor} ${entry.archived ? "archived" : "unarchived"}`;
    case "renamed":
      return `${entry.timestamp}${actor} renamed: ${JSON.stringify(entry.from)} \u2192 ${JSON.stringify(entry.to)}`;
    case "moved": {
      const from = `${entry.fromParentKey ?? "root"}${entry.fromPosition !== void 0 ? `#${entry.fromPosition}` : ""}`;
      const to = `${entry.toParentKey ?? "root"}${entry.toPosition !== void 0 ? `#${entry.toPosition}` : ""}`;
      return `${entry.timestamp}${actor} moved: ${from} \u2192 ${to}`;
    }
    case "prerequisites": {
      const parts = [];
      if (entry.added?.length) parts.push(`+${entry.added.join(",")}`);
      if (entry.removed?.length) parts.push(`-${entry.removed.join(",")}`);
      return `${entry.timestamp}${actor} prerequisites${parts.length ? `: ${parts.join(" ")}` : ""}`;
    }
    case "attachments": {
      const parts = [];
      if (entry.added?.length) parts.push(`+${entry.added.join(", ")}`);
      if (entry.removed?.length) parts.push(`-${entry.removed.join(", ")}`);
      return `${entry.timestamp}${actor} attachments${parts.length ? `: ${parts.join(" ")}` : ""}`;
    }
    case "linked":
      return `${entry.timestamp}${actor} linked: ${entry.parentKey ?? "root"}`;
    case "unlinked":
      return `${entry.timestamp}${actor} unlinked: ${entry.parentKey ?? "root"}`;
    case "description":
      return `${entry.timestamp}${actor} description`;
    case "deleted":
      return `${entry.timestamp}${actor} deleted`;
    case "restored":
      return `${entry.timestamp}${actor} restored`;
    default:
      return `${entry.timestamp}${actor} ${entry.kind}`;
  }
}
function appendIndentedBody(text, linePad, out) {
  const cleaned = String(text ?? "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (cleaned === "") return;
  for (const line of cleaned.split("\n")) out.push(line === "" ? "\n" : `${linePad}${line}
`);
}
function textItem(node, depth, detailMode, showDescriptions, out) {
  out.push(textRow(node, depth));
  const pad = "  ".repeat(depth + 1);
  if (showDescriptions && typeof node.description === "string" && node.description.trim()) {
    out.push(`${pad}- description:
`);
    appendIndentedBody(node.description, "  ".repeat(depth + 2), out);
  }
  const prerequisites = Array.isArray(node.prerequisites) ? node.prerequisites : [];
  if (prerequisites.length > 0) {
    out.push(`${pad}- prerequisites:
`);
    for (const p of prerequisites) out.push(textRow(p, depth + 2));
  }
  const attachments = Array.isArray(node.attachments) ? node.attachments : [];
  if (attachments.length > 0) {
    const attPad = "  ".repeat(depth + 2);
    out.push(`${pad}- attachments:
`);
    for (const a of attachments) {
      const rendered = a.label ? `[${a.label}](${a.target})` : a.target;
      out.push(`${attPad}- ${rendered}
`);
    }
  }
  if (!detailMode) return;
  const history = Array.isArray(node.history) ? node.history : [];
  const entryPad = "  ".repeat(depth + 2);
  const linePad = "  ".repeat(depth + 3);
  if (detailMode === "history") {
    if (history.length > 0) {
      out.push(`${pad}- history:
`);
      for (const entry of history) {
        out.push(`${entryPad}- ${formatHistoryHeader(entry)}
`);
        if (entry.kind === "note") appendIndentedBody(entry.text, linePad, out);
      }
    }
    return;
  }
  const notes = history.filter((e) => e.kind === "note");
  if (notes.length > 0) {
    out.push(`${pad}- notes:
`);
    for (const note of notes) {
      out.push(`${entryPad}- ${note.timestamp}${note.by ? ` (${note.by})` : ""}
`);
      appendIndentedBody(note.text, linePad, out);
    }
  }
}
function formatTree(view, opts = {}) {
  const entries = Array.isArray(view) ? view : view?.items ?? [];
  const targetKey = Array.isArray(view) ? null : view?.targetKey ?? null;
  const mode = opts.history === true ? "history" : opts.notes === true ? "notes" : null;
  const showDescriptions = opts.descriptions === true || mode !== null;
  const anyDetail = mode !== null || showDescriptions;
  const out = [];
  const walk = (node, depth, on) => {
    const active = on || anyDetail && node.key === targetKey;
    textItem(node, depth, active ? mode : null, active && showDescriptions, out);
    if (Array.isArray(node.children)) for (const child of node.children) walk(child, depth + 1, active);
  };
  for (const entry of entries) walk(entry, 0, anyDetail && targetKey === null);
  return out.join("");
}
function findViewNode(nodes, key) {
  for (const node of nodes ?? []) {
    if (node.key === key) return node;
    const found = findViewNode(node.children, key);
    if (found) return found;
  }
  return null;
}
function buildAddView(store, rootKeys) {
  const firstRoot = findByKey(store.items, rootKeys[0]);
  if (!firstRoot) return null;
  const rootSet = new Set(rootKeys);
  const lineage = [...ancestorsOf(store.items, firstRoot), firstRoot];
  const leaf = (item) => toPublicItem(store.items, item);
  function expanded(item) {
    if (isLinkEntry(item)) return leaf(item);
    return {
      ...toPublicItem(store.items, item),
      children: _childrenOf(store.items, item.key).map(expanded)
    };
  }
  let level = _childrenOf(store.items, firstRoot.parentKey || null).map(
    (it) => rootSet.has(it.key) ? expanded(it) : leaf(it)
  );
  for (let i = lineage.length - 2; i >= 0; i--) {
    const ancestor = lineage[i];
    level = [{
      ...toPublicItem(store.items, ancestor),
      children: level
    }];
  }
  return {
    targetKey: firstRoot.key,
    items: level
  };
}
function formatTarget(view, opts = {}) {
  const node = view?.targetKey ? findViewNode(view.items, view.targetKey) : null;
  if (!node) return "";
  const mode = opts.history === true ? "history" : opts.notes === true ? "notes" : null;
  const showDescriptions = opts.descriptions === true || mode !== null;
  const out = [];
  textItem(node, 0, mode, showDescriptions, out);
  return out.join("");
}
function formatAddResult(result, opts = {}) {
  if (!result) return "";
  if (!Array.isArray(result.addedKeys) || result.addedKeys.length === 0) {
    return formatTarget(result, opts);
  }
  const addedSet = new Set(result.addedKeys);
  const roots = [];
  const collect = (nodes) => {
    for (const node of nodes ?? []) {
      if (addedSet.has(node.key)) {
        roots.push(node);
        continue;
      }
      if (Array.isArray(node.children)) collect(node.children);
    }
  };
  collect(result.items);
  return roots.length > 0 ? formatTree(roots, opts) : formatTarget(result, opts);
}
function formatDeleteResult(result) {
  const { deleted, descendantCount = 0 } = result ?? {};
  const where = deleted?.path ?? deleted?.key;
  const title = JSON.stringify(deleted?.title ?? "");
  if (deleted?.linkTo) return `Deleted the link at ${where} to ${title}.`;
  const tail = descendantCount > 0 ? ` and its ${descendantCount} descendant${descendantCount === 1 ? "" : "s"}` : "";
  return `Deleted ${where} ${title}${tail}.`;
}
function formatErrorText(error2) {
  const code = error2?.code ?? "noggin-error";
  const message = error2?.message ?? String(error2 ?? "unknown error");
  const fields = Object.entries(error2?.data ?? {}).filter(([name, value]) => name !== "verb" && value !== void 0).map(([name, value]) => `${name}=${JSON.stringify(value)}`);
  return `Error (${code}): ${message}${fields.length ? `; ${fields.join(", ")}` : ""}`;
}
function formatError2({ verb, error: error2 } = {}) {
  const isNoggin = error2 instanceof NogginError;
  const message = error2 instanceof Error ? error2.message : String(error2 ?? "unknown error");
  const code = isNoggin ? error2.code : "noggin-error";
  const exitCode = isNoggin ? error2.exitCode : 1;
  const data = isNoggin ? error2.data : void 0;
  return {
    status: "error",
    envelopeVersion: RESPONSE_ENVELOPE_VERSION,
    verb: verb || null,
    error: { code, message, exitCode, ...data && Object.keys(data).length > 0 ? { data } : {} }
  };
}
function requireBy(opts, verb) {
  const by = typeof opts.by === "string" ? opts.by.trim() : "";
  if (!by) usage("by-required", "by required: who is making the change", { verb });
  return by;
}
function withStamps(ops, by, at) {
  const keys = [...new Set(ops.map((op) => op.key))];
  return [...ops, ...keys.map((key) => ({ type: "set", key, patch: { lastChangedBy: by, lastChangedAt: at } }))];
}
function resolveKey(store, key, verb) {
  if (typeof key !== "string") {
    usage("invalid-key", `key must be a string (got ${key === null ? "null" : typeof key})`, { ...verb ? { verb } : {} });
  }
  const k = key.trim();
  if (!k) usage("key-required", "key required", { ...verb ? { verb } : {} });
  if (OUTLINE_PATH.test(k)) {
    usage("invalid-key", `expected an item key, got outline path '${k}'`, { ...verb ? { verb } : {}, key: k, path: k });
  }
  const item = findByKey(store.items, k);
  if (!item) runtime("item-not-found", `no item with key '${k}'`, { ...verb ? { verb } : {}, key: k });
  return item;
}
function resolvePlacement(snapshot, placement, commandName) {
  if (!placement) return null;
  const { kind, anchor } = placement;
  if (!kind || anchor === void 0 || anchor === null || anchor === "") {
    usage("placement-missing", "placement requires both kind and anchor", { verb: commandName });
  }
  if (kind !== "before" && kind !== "after" && kind !== "into") {
    usage("placement-invalid", "unknown placement kind", { verb: commandName, kind });
  }
  const anchorItem = resolveKey(snapshot, anchor, commandName);
  return { kind, anchor: anchorItem };
}
function placementToTarget(snapshot, placement) {
  const { kind, anchor } = placement;
  if (kind === "into") {
    return { parentKey: itemOf(snapshot.items, anchor).key, position: "end" };
  }
  const siblings = _childrenOf(snapshot.items, anchor.parentKey ?? null);
  const idx = siblings.findIndex((s) => s.key === anchor.key);
  return {
    parentKey: anchor.parentKey ?? null,
    position: kind === "before" ? idx : idx + 1
  };
}
function nogginSnapshot(noggin) {
  return { items: noggin.items };
}
function applyOps(doc, ops) {
  if (!Array.isArray(ops)) usage("invalid-op", "ops must be an array");
  for (const op of ops) applyOp(doc, op);
  validateDocument(doc);
  return doc;
}
function recordCollaboratorOp(by, opts) {
  const name = cleanCollaboratorName(opts?.byName);
  return { type: "recordCollaborator", id: by, ...name ? { name } : {} };
}
function applyOp(doc, op) {
  if (!op || typeof op !== "object") usage("invalid-op", "op must be an object");
  switch (op.type) {
    case "add":
      return opAdd(doc, op);
    case "remove":
      return opRemove(doc, op);
    case "set":
      return opSet(doc, op);
    case "history":
      return opHistory(doc, op);
    case "move":
      return opMove(doc, op);
    case "setTitle":
      return opSetTitle(doc, op);
    case "setInstructions":
      return opSetInstructions(doc, op);
    case "setSkill":
      return opSetSkill(doc, op);
    case "deleteSkill":
      return opDeleteSkill(doc, op);
    case "recordCollaborator":
      return opRecordCollaborator(doc, op);
    case "archiveCollaborator":
      return opArchiveCollaborator(doc, op);
    case "setCollaboratorAppearance":
      return opSetCollaboratorAppearance(doc, op);
    case "replaceCollaborator":
      return opReplaceCollaborator(doc, op);
    case "recordDeleted":
      return opRecordDeleted(doc, op);
    case "removeDeleted":
      return opRemoveDeleted(doc, op);
    default:
      usage("invalid-op", "unknown op type", { opType: op && op.type });
  }
}
function opRecordDeleted(doc, op) {
  if (!Array.isArray(op.items)) usage("invalid-op", "recordDeleted op requires items array");
  if (op.items.length === 0) return;
  if (!Array.isArray(doc.deleted)) doc.deleted = [];
  const incomingKeys = new Set(op.items.map((it) => it.key));
  doc.deleted = doc.deleted.filter((it) => !incomingKeys.has(it.key));
  for (const raw of op.items) {
    doc.deleted.push({
      key: raw.key,
      parentKey: raw.parentKey ?? null,
      title: raw.title,
      ...typeof raw.description === "string" && raw.description.trim() ? { description: normalizeDescription(raw.description, "invalid-op", { key: raw.key }) } : {},
      status: raw.status ?? "pending",
      ...raw.paused ? { paused: true } : {},
      ...raw.archived ? { archived: true } : {},
      ...createdOf(raw),
      ...stampOf(raw),
      history: Array.isArray(raw.history) ? raw.history.map(normalizeHistoryEntry) : [],
      ...Array.isArray(raw.after) && raw.after.length ? { after: [...raw.after] } : {},
      ...Array.isArray(raw.attachments) && raw.attachments.length ? { attachments: cloneAttachments(raw.attachments) } : {}
    });
  }
}
function opRemoveDeleted(doc, op) {
  if (!Array.isArray(op.keys)) usage("invalid-op", "removeDeleted op requires keys array");
  if (!Array.isArray(doc.deleted)) return;
  const removeSet = new Set(op.keys);
  doc.deleted = doc.deleted.filter((it) => !removeSet.has(it.key));
  if (doc.deleted.length === 0) delete doc.deleted;
}
function opSetTitle(doc, op) {
  if (typeof op.title !== "string") usage("invalid-op", "setTitle op requires title");
  const trimmed = op.title.trim();
  if (LINE_BREAK.test(trimmed)) usage("invalid-title", "title must be one line", { verb: "setTitle" });
  if (trimmed) doc.title = trimmed;
  else delete doc.title;
}
function opSetInstructions(doc, op) {
  if (typeof op.text !== "string") usage("invalid-op", "setInstructions op requires text");
  if (op.text) doc.instructions = op.text;
  else delete doc.instructions;
}
function opSetSkill(doc, op) {
  const skill = normalizeSkillEntry(op.skill, "invalid-skill", { verb: "setSkill" });
  const renameFrom = op.renameFrom !== void 0 ? String(op.renameFrom).trim() : "";
  if (!Array.isArray(doc.skills)) doc.skills = [];
  const nextKey = skill.name.toLowerCase();
  if (renameFrom) {
    const fromKey = renameFrom.toLowerCase();
    const fromIdx = doc.skills.findIndex((s) => s.name.toLowerCase() === fromKey);
    if (fromIdx === -1) {
      runtime("skill-not-found", `no skill named '${renameFrom}'`, { verb: "setSkill", name: renameFrom });
    }
    const collisionIdx = doc.skills.findIndex((s, i) => i !== fromIdx && s.name.toLowerCase() === nextKey);
    if (collisionIdx !== -1) {
      usage("duplicate-skill", `skill '${skill.name}' already exists`, { verb: "setSkill", name: skill.name });
    }
    doc.skills[fromIdx] = skill;
    return;
  }
  const existingIdx = doc.skills.findIndex((s) => s.name.toLowerCase() === nextKey);
  if (existingIdx !== -1) doc.skills[existingIdx] = skill;
  else doc.skills.push(skill);
}
function opDeleteSkill(doc, op) {
  const name = typeof op.name === "string" ? op.name.trim() : "";
  if (!name) usage("invalid-op", "deleteSkill op requires name");
  const needle = name.toLowerCase();
  const list = Array.isArray(doc.skills) ? doc.skills : [];
  const idx = list.findIndex((s) => s.name.toLowerCase() === needle);
  if (idx === -1) {
    runtime("skill-not-found", `no skill named '${name}'`, { verb: "deleteSkill", name });
  }
  doc.skills.splice(idx, 1);
  if (doc.skills.length === 0) delete doc.skills;
}
function opRecordCollaborator(doc, op) {
  const id = typeof op.id === "string" ? op.id.trim() : "";
  if (!id) usage("invalid-op", "recordCollaborator op requires id");
  const name = cleanCollaboratorName(op.name);
  if (!Array.isArray(doc.collaborators)) doc.collaborators = [];
  const existing = doc.collaborators.find((c) => c.id === id);
  if (existing) {
    if (name) existing.name = name;
    if (existing.archived) delete existing.archived;
    return;
  }
  doc.collaborators.push({
    id,
    ...name ? { name } : {},
    color: defaultCollaboratorColor(id, doc.collaborators)
  });
}
function opReplaceCollaborator(doc, op) {
  const from = typeof op.from === "string" ? op.from.trim() : "";
  const to = typeof op.to === "string" ? op.to.trim() : "";
  if (!from || !to || from === to) usage("invalid-op", "replaceCollaborator op requires two different ids");
  const swap = (record2, field) => {
    if (record2[field] === from) record2[field] = to;
  };
  for (const item of [...doc.items, ...doc.deleted ?? []]) {
    swap(item, "createdBy");
    swap(item, "lastChangedBy");
    for (const entry of item.history ?? []) swap(entry, "by");
  }
  if (!Array.isArray(doc.collaborators)) doc.collaborators = [];
  const name = cleanCollaboratorName(op.name);
  const replaced = doc.collaborators.find((c) => c.id === from);
  const existing = doc.collaborators.find((c) => c.id === to);
  if (existing) {
    if (name) existing.name = name;
    if (replaced) doc.collaborators.splice(doc.collaborators.indexOf(replaced), 1);
  } else if (replaced) {
    replaced.id = to;
    if (name) replaced.name = name;
    replaced.color ??= defaultCollaboratorColor(to, doc.collaborators);
  } else {
    opRecordCollaborator(doc, { id: to, name });
  }
}
function opArchiveCollaborator(doc, op) {
  const id = typeof op.id === "string" ? op.id.trim() : "";
  if (!id) usage("invalid-op", "archiveCollaborator op requires id");
  if (typeof op.archived !== "boolean") usage("invalid-op", "archiveCollaborator op requires boolean archived");
  if (!Array.isArray(doc.collaborators)) return;
  const existing = doc.collaborators.find((c) => c.id === id);
  if (!existing) return;
  if (op.archived) existing.archived = true;
  else delete existing.archived;
}
function opSetCollaboratorAppearance(doc, op) {
  const id = typeof op.id === "string" ? op.id.trim() : "";
  if (!id) usage("invalid-op", "setCollaboratorAppearance op requires id");
  if (op.color !== void 0 && op.color !== null && (!Number.isInteger(op.color) || op.color < 0)) {
    usage("invalid-op", "setCollaboratorAppearance op color must be a non-negative integer or null");
  }
  if (op.icon !== void 0 && op.icon !== null && (typeof op.icon !== "string" || !COLLABORATOR_ICON_SET.has(op.icon))) {
    usage("invalid-op", "setCollaboratorAppearance op icon must be a valid collaborator icon or null");
  }
  if (!Array.isArray(doc.collaborators)) return;
  const existing = doc.collaborators.find((c) => c.id === id);
  if (!existing) return;
  if (op.color !== void 0) existing.color = op.color;
  if (op.icon !== void 0) {
    if (op.icon === null) delete existing.icon;
    else existing.icon = op.icon;
  }
}
function insertAtPosition(items, item, parentKey, position) {
  const pkey = parentKey ?? null;
  if (position === "end") {
    items.push(item);
    return;
  }
  if (typeof position !== "number" || position < 0) {
    usage("invalid-op", "invalid position", { position });
  }
  const siblings = items.filter((i) => (i.parentKey ?? null) === pkey);
  if (position >= siblings.length) {
    if (siblings.length === 0) {
      items.push(item);
      return;
    }
    const last = siblings[siblings.length - 1];
    items.splice(items.indexOf(last) + 1, 0, item);
    return;
  }
  const before = siblings[position];
  items.splice(items.indexOf(before), 0, item);
}
function opAdd(doc, op) {
  if (!op.item || !op.item.key) usage("invalid-op", "add op requires item with key");
  if (doc.items.some((i) => i.key === op.item.key)) {
    usage("invalid-op", "add op references existing key", { key: op.item.key });
  }
  let parentKey = op.parentKey ?? null;
  let position = op.position;
  if (op.placement) {
    const { kind, anchor } = op.placement;
    if (kind !== "before" && kind !== "after" && kind !== "into") {
      usage("placement-invalid", "unknown placement kind", { kind });
    }
    const anchorEntry = findByKey(doc.items, anchor);
    if (!anchorEntry) {
      runtime("item-not-found", `no item with key '${anchor}'`, { key: anchor });
    }
    ({ parentKey, position } = placementToTarget(doc, { kind, anchor: anchorEntry }));
  }
  const item = isLinkEntry(op.item) ? {
    key: op.item.key,
    parentKey,
    linkTo: op.item.linkTo,
    createdAt: op.item.createdAt
  } : {
    key: op.item.key,
    parentKey,
    title: op.item.title,
    ...op.item.description !== void 0 && normalizeDescription(op.item.description, "invalid-op", { key: op.item.key }) !== void 0 ? { description: normalizeDescription(op.item.description, "invalid-op", { key: op.item.key }) } : {},
    status: op.item.status ?? "pending",
    ...op.item.paused ? { paused: true } : {},
    ...op.item.archived ? { archived: true } : {},
    ...createdOf(op.item),
    ...stampOf(op.item),
    history: Array.isArray(op.item.history) ? op.item.history.map(normalizeHistoryEntry) : [],
    ...Array.isArray(op.item.after) && op.item.after.length ? { after: [...op.item.after] } : {},
    ...Array.isArray(op.item.attachments) && op.item.attachments.length ? { attachments: normalizeAttachmentsList(op.item.attachments, op.item.key) } : {}
  };
  insertAtPosition(doc.items, item, parentKey, position);
}
function opRemove(doc, op) {
  if (!Array.isArray(op.keys)) usage("invalid-op", "remove op requires keys array");
  const removeSet = new Set(op.keys);
  doc.items = doc.items.filter((i) => !removeSet.has(i.key));
}
function opSet(doc, op) {
  if (!op.key) usage("invalid-op", "set op requires key");
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) usage("invalid-op", "set op references unknown key", { key: op.key });
  if (isLinkEntry(item)) usage("invalid-op", "set op cannot target a link", { key: op.key });
  if (!op.patch || typeof op.patch !== "object") usage("invalid-op", "set op requires patch object");
  if (op.patch.title !== void 0) item.title = op.patch.title;
  if (op.patch.description !== void 0) {
    if (op.patch.description !== null && typeof op.patch.description !== "string") {
      usage("invalid-op", "set op description must be a string or null", { key: op.key });
    }
    const cleaned = normalizeDescription(op.patch.description, "invalid-op", { key: op.key });
    if (cleaned !== void 0) item.description = cleaned;
    else delete item.description;
  }
  if (op.patch.status !== void 0) {
    if (!STATUSES.includes(op.patch.status)) usage("invalid-op", "set op status must be draft, pending, in_progress, or done", { key: op.key });
    item.status = op.patch.status;
  }
  if (op.patch.paused !== void 0) {
    if (op.patch.paused) item.paused = true;
    else delete item.paused;
  }
  if (op.patch.archived !== void 0) {
    if (op.patch.archived) item.archived = true;
    else delete item.archived;
  }
  if (op.patch.after !== void 0) {
    if (!Array.isArray(op.patch.after)) usage("invalid-op", "set op after must be a list of keys", { key: op.key });
    if (op.patch.after.length) item.after = [...op.patch.after];
    else delete item.after;
  }
  if (op.patch.attachments !== void 0) {
    if (!Array.isArray(op.patch.attachments)) usage("invalid-op", "set op attachments must be a list", { key: op.key });
    if (op.patch.attachments.length) item.attachments = normalizeAttachmentsList(op.patch.attachments, op.key);
    else delete item.attachments;
  }
  if (op.patch.lastChangedBy !== void 0) item.lastChangedBy = op.patch.lastChangedBy;
  if (op.patch.lastChangedAt !== void 0) item.lastChangedAt = op.patch.lastChangedAt;
}
function createdOf(item) {
  return {
    ...item.createdAt !== void 0 ? { createdAt: item.createdAt } : {},
    ...item.createdBy !== void 0 ? { createdBy: item.createdBy } : {}
  };
}
function stampOf(item) {
  return {
    ...item.lastChangedBy !== void 0 ? { lastChangedBy: item.lastChangedBy } : {},
    ...item.lastChangedAt !== void 0 ? { lastChangedAt: item.lastChangedAt } : {}
  };
}
function opHistory(doc, op) {
  if (!op.key) usage("invalid-op", "history op requires key");
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) usage("invalid-op", "history op references unknown key", { key: op.key });
  if (isLinkEntry(item)) usage("invalid-op", "history op cannot target a link", { key: op.key });
  if (!op.entry || typeof op.entry !== "object") usage("invalid-op", "history op requires entry");
  if (!Array.isArray(item.history)) item.history = [];
  item.history.push(normalizeHistoryEntry(op.entry));
}
function opMove(doc, op) {
  if (!op.key) usage("invalid-op", "move op requires key");
  const item = doc.items.find((i) => i.key === op.key);
  if (!item) {
    if (op.placement) runtime("item-not-found", `no item with key '${op.key}'`, { key: op.key });
    usage("invalid-op", "move op references unknown key", { key: op.key });
  }
  if (op.placement) {
    const { kind, anchor: anchorKey } = op.placement;
    if (kind !== "before" && kind !== "after" && kind !== "into") {
      usage("placement-invalid", "unknown placement kind", { verb: "move", kind });
    }
    const anchorEntry = findByKey(doc.items, anchorKey);
    if (!anchorEntry) {
      runtime("item-not-found", `no item with key '${anchorKey}'`, { verb: "move", key: anchorKey });
    }
    if (kind === "into") {
      const anchor = itemOf(doc.items, anchorEntry);
      if (item.key === anchor.key) {
        runtime("cycle", "cannot move item into itself", { verb: "move", path: _pathOf(doc.items, item), title: item.title, placementKind: kind });
      }
      if (isDescendant(doc.items, anchor, item)) {
        runtime("cycle", "cannot move item into its own subtree", { verb: "move", path: _pathOf(doc.items, item), title: item.title, placementKind: kind });
      }
      const idx3 = doc.items.indexOf(item);
      doc.items.splice(idx3, 1);
      item.parentKey = anchor.key;
      insertAtPosition(doc.items, item, anchor.key, "end");
      return;
    }
    if (anchorEntry.key === item.key) return;
    if (isDescendant(doc.items, anchorEntry, item)) {
      runtime("cycle", "cannot move item next to its own descendant", { verb: "move", path: _pathOf(doc.items, item), title: item.title, placementKind: kind });
    }
    const idx2 = doc.items.indexOf(item);
    doc.items.splice(idx2, 1);
    const parentKey = anchorEntry.parentKey ?? null;
    item.parentKey = parentKey;
    const siblings = _childrenOf(doc.items, parentKey);
    const anchorIdx = siblings.findIndex((s) => s.key === anchorEntry.key);
    const position = kind === "before" ? anchorIdx : anchorIdx + 1;
    insertAtPosition(doc.items, item, parentKey, position);
    return;
  }
  const idx = doc.items.indexOf(item);
  doc.items.splice(idx, 1);
  item.parentKey = op.parentKey ?? null;
  insertAtPosition(doc.items, item, op.parentKey, op.position);
}
function projectOps(noggin, ops) {
  const doc = { schemaVersion: SCHEMA_VERSION, items: noggin.items.map(cloneEntry) };
  for (const op of ops) applyOp(doc, op);
  return doc;
}
function cloneHistoryEntry(entry) {
  if (entry.kind === "prerequisites" || entry.kind === "attachments") {
    return {
      ...entry,
      ...entry.added ? { added: [...entry.added] } : {},
      ...entry.removed ? { removed: [...entry.removed] } : {}
    };
  }
  return { ...entry };
}
function cloneEntry(i) {
  if (isLinkEntry(i)) {
    return { key: i.key, parentKey: i.parentKey ?? null, linkTo: i.linkTo, createdAt: i.createdAt };
  }
  return {
    key: i.key,
    parentKey: i.parentKey ?? null,
    title: i.title,
    ...typeof i.description === "string" && i.description ? { description: i.description } : {},
    status: i.status,
    ...i.paused ? { paused: true } : {},
    ...i.archived ? { archived: true } : {},
    ...createdOf(i),
    ...stampOf(i),
    history: (i.history || []).map(cloneHistoryEntry),
    ...Array.isArray(i.after) && i.after.length ? { after: [...i.after] } : {},
    ...Array.isArray(i.attachments) && i.attachments.length ? { attachments: cloneAttachments(i.attachments) } : {}
  };
}
function runTransactionPlan(before, plan) {
  const planned = plan(before);
  refusePromise(planned, "plan");
  const ops = planned && Array.isArray(planned.ops) ? planned.ops : null;
  if (!ops) throw new NogginError("transact plan must return { ops }", { code: "invalid-op", exitCode: 2 });
  let after = before;
  if (ops.length > 0) {
    const working = applyOps(structuredClone(before), ops);
    if (!documentsEqual(before, working)) after = freezeDocument(working);
  }
  const value = typeof planned.result === "function" ? planned.result(after) : void 0;
  refusePromise(value, "plan's result");
  return { value, before, after, changes: diffDocuments(before, after) };
}
function refusePromise(value, what) {
  if (typeof value?.then !== "function") return;
  Promise.resolve(value).catch(() => {
  });
  throw new NogginError(`a transact ${what} can't be a promise`, { code: "invalid-op", exitCode: 2 });
}
function createQueue() {
  let last = Promise.resolve();
  return {
    run(task, signal) {
      const before = last;
      const result = (async () => {
        await unlessAborted(before, signal);
        return task();
      })();
      last = before.then(() => result).then(() => {
      }, () => {
      });
      return result;
    },
    idle: () => last
  };
}
function unlessAborted(promise, signal) {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop);
    if (signal.aborted) stop();
    promise.then(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    });
  });
}
var verbs = {
  add: verbAdd,
  move: verbMove,
  done: verbDone,
  edit: verbEdit,
  show: verbShow,
  note: verbNote,
  delete: verbDelete,
  restore: verbRestore,
  copy: verbCopy,
  link: verbLink,
  setTitle: verbSetTitle,
  setInstructions: verbSetInstructions,
  setSkill: verbSetSkill,
  deleteSkill: verbDeleteSkill,
  archiveCollaborator: verbArchiveCollaborator,
  setCollaboratorAppearance: verbSetCollaboratorAppearance,
  replaceCollaborator: verbReplaceCollaborator
};
function bindNogginVerbs(noggin) {
  for (const verb of Object.keys(verbs)) {
    if (verb === "copy") continue;
    noggin[verb] = (opts, { signal } = {}) => verbs[verb](noggin, opts, signal ? { ...noggin._verbCtx, signal } : noggin._verbCtx);
  }
  return noggin;
}
async function runTransaction(noggin, ctx, plan) {
  const tx = await noggin.transact(plan, { signal: ctx?.signal });
  if (ctx && typeof ctx.onTransaction === "function") {
    try {
      ctx.onTransaction(tx);
    } catch {
    }
  }
  return tx.value;
}
function requiredTarget(doc, opts, verb) {
  if (opts.key === void 0 || opts.key === null || opts.key === "") {
    usage("key-required", "key required", { verb });
  }
  return resolveKey(doc, opts.key, verb);
}
function requireOneLineTitle(title, verb) {
  if (LINE_BREAK.test(title)) usage("invalid-title", "title must be one line", { verb });
}
var ADD_ITEM_FIELDS = ["title", "description", "ref", "status", "paused", "notes", "attachments", "prerequisites", "children"];
function dedupeAddedAttachments(parsed) {
  const out = [];
  for (const incoming of parsed) {
    const idx = out.findIndex((a) => a.target === incoming.target);
    const entry = incoming.label !== void 0 ? { target: incoming.target, label: incoming.label } : { target: incoming.target };
    if (idx === -1) out.push(entry);
    else if (incoming.hasLabel) out[idx] = entry;
  }
  return out;
}
function normalizeAddNode(raw, { allowUndefinedTitle, seenRefs }) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    usage("option-misused", "each item in add must be an object", { verb: "add", option: "items" });
  }
  if (raw.title === void 0) {
    if (!allowUndefinedTitle) usage("title-required", "title required", { verb: "add" });
  } else if (typeof raw.title !== "string") {
    usage("option-misused", "title must be a string", { verb: "add", option: "title" });
  }
  const title = raw.title === void 0 ? "" : raw.title;
  requireOneLineTitle(title, "add");
  const description = raw.description !== void 0 ? normalizeDescription(raw.description, "option-misused", { verb: "add", option: "description" }) : void 0;
  let ref;
  if (raw.ref !== void 0) {
    if (typeof raw.ref !== "string" || !BATCH_REF_PATTERN.test(raw.ref)) {
      usage("option-misused", "ref must start with '%' followed by letters, digits, '-' or '_'", { verb: "add", option: "ref" });
    }
    if (seenRefs.has(raw.ref)) {
      usage("option-misused", `duplicate ref '${raw.ref}' in add batch`, { verb: "add", option: "ref" });
    }
    seenRefs.add(raw.ref);
    ref = raw.ref;
  }
  const status = raw.status ?? "pending";
  if (!STATUSES.includes(status)) {
    usage("option-misused", "status must be draft, pending, in_progress, or done", { verb: "add", option: "status" });
  }
  let paused = false;
  if (raw.paused !== void 0) {
    if (typeof raw.paused !== "boolean") {
      usage("option-misused", "paused must be a boolean", { verb: "add", option: "paused" });
    }
    if (raw.paused && status === "done") {
      usage("option-misused", "a done item cannot be paused", { verb: "add", option: "paused" });
    }
    paused = raw.paused;
  }
  const notes = [];
  if (raw.notes !== void 0) {
    if (!Array.isArray(raw.notes) || !raw.notes.every((t) => typeof t === "string")) {
      usage("option-misused", "notes must be a list of strings", { verb: "add", option: "notes" });
    }
    for (const text of raw.notes) {
      if (!text.trim()) usage("text-required", "note text required", { verb: "add" });
      notes.push(text);
    }
  }
  const attachments = raw.attachments !== void 0 ? dedupeAddedAttachments(addAttachmentsOption(raw.attachments, "add", "attachments")) : [];
  const prerequisites = [];
  if (raw.prerequisites !== void 0) {
    if (!Array.isArray(raw.prerequisites) || !raw.prerequisites.every((k) => typeof k === "string" && k)) {
      usage("option-misused", "prerequisites must be a list of keys or %refs", { verb: "add", option: "prerequisites" });
    }
    for (const k of raw.prerequisites) {
      if (k.startsWith("%") && !BATCH_REF_PATTERN.test(k)) {
        usage("option-misused", "batch ref must start with '%' followed by letters, digits, '-' or '_'", { verb: "add", option: "prerequisites" });
      }
      prerequisites.push(k);
    }
  }
  let children = [];
  if (raw.children !== void 0) {
    if (!Array.isArray(raw.children)) {
      usage("option-misused", "children must be an array of items", { verb: "add", option: "children" });
    }
    children = raw.children.map((c) => normalizeAddNode(c, { allowUndefinedTitle: false, seenRefs }));
  }
  return { title, description, ref, status, paused, notes, attachments, prerequisites, children };
}
function countOpenSpecDescendants(spec) {
  let count = 0;
  for (const child of spec.children) {
    if (child.status !== "done") count++;
    count += countOpenSpecDescendants(child);
  }
  return count;
}
async function verbAdd(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "add");
  const seenRefs = /* @__PURE__ */ new Set();
  let rootSpecs;
  if (opts.items !== void 0) {
    for (const field of ADD_ITEM_FIELDS) {
      if (opts[field] !== void 0) {
        usage("option-misused", "items cannot be combined with top-level item fields", { verb: "add", option: "items" });
      }
    }
    if (!Array.isArray(opts.items) || opts.items.length === 0) {
      usage("option-misused", "items must be a non-empty array of items", { verb: "add", option: "items" });
    }
    rootSpecs = opts.items.map((item) => normalizeAddNode(item, { allowUndefinedTitle: false, seenRefs }));
  } else {
    rootSpecs = [normalizeAddNode({
      title: opts.title,
      description: opts.description,
      ref: opts.ref,
      status: opts.status,
      paused: opts.paused,
      notes: opts.notes,
      attachments: opts.attachments,
      prerequisites: opts.prerequisites,
      children: opts.children
    }, { allowUndefinedTitle: true, seenRefs })];
  }
  return runTransaction(noggin, ctx, (doc) => {
    const placement = resolvePlacement(doc, opts.placement, "add");
    const rootParentKey = placement ? placementToTarget(doc, placement).parentKey : null;
    const at = nowIso(ctx);
    const entries = [];
    const rootEntries = [];
    const addedKeys = [];
    const refToKey = /* @__PURE__ */ new Map();
    const refs = {};
    const allocate = (spec, parentKey, isRoot, rootIndex) => {
      const key = newKey(ctx);
      addedKeys.push(key);
      if (spec.ref) {
        refToKey.set(spec.ref, key);
        refs[spec.ref] = key;
      }
      const entry = { spec, key, parentKey, isRoot, rootIndex, after: [] };
      entries.push(entry);
      if (isRoot) rootEntries.push(entry);
      for (const child of spec.children) allocate(child, key, false, -1);
    };
    rootSpecs.forEach((spec, idx) => allocate(spec, rootParentKey, true, idx));
    for (const entry of entries) {
      const seen = /* @__PURE__ */ new Set();
      for (const rawPre of entry.spec.prerequisites) {
        let preKey;
        if (rawPre.startsWith("%")) {
          preKey = refToKey.get(rawPre);
          if (!preKey) {
            runtime("item-not-found", `no item with ref '${rawPre}' in add batch`, { verb: "add", key: rawPre });
          }
        } else {
          preKey = resolveItemKey(doc, rawPre, "add").key;
        }
        if (preKey === entry.key) {
          runtime("cycle", "prerequisites cannot form a loop", {
            verb: "add",
            title: entry.spec.title,
            prerequisite: true,
            prerequisiteTitle: entry.spec.title
          });
        }
        if (!seen.has(preKey)) {
          seen.add(preKey);
          entry.after.push(preKey);
        }
      }
    }
    const afterMap = /* @__PURE__ */ new Map();
    const metaByKey = /* @__PURE__ */ new Map();
    for (const it of doc.items) {
      if (!isLinkEntry(it)) {
        afterMap.set(it.key, afterKeysOf(it));
        metaByKey.set(it.key, { key: it.key, title: it.title, status: it.status, existing: it });
      }
    }
    for (const entry of entries) {
      afterMap.set(entry.key, entry.after);
      metaByKey.set(entry.key, { key: entry.key, title: entry.spec.title, status: entry.spec.status, existing: null });
    }
    const reaches = (startKey, targetKey) => {
      const visited = /* @__PURE__ */ new Set();
      const stack = [...afterMap.get(startKey) ?? []];
      while (stack.length > 0) {
        const k = stack.pop();
        if (k === targetKey) return true;
        if (visited.has(k)) continue;
        visited.add(k);
        const next = afterMap.get(k);
        if (next) for (const n of next) stack.push(n);
      }
      return false;
    };
    for (const entry of entries) {
      for (const preKey of entry.after) {
        if (reaches(preKey, entry.key)) {
          runtime("cycle", "prerequisites cannot form a loop", {
            verb: "add",
            title: entry.spec.title,
            prerequisite: true,
            prerequisiteTitle: metaByKey.get(preKey)?.title
          });
        }
      }
    }
    for (const entry of entries) {
      if (entry.spec.status !== "done") continue;
      const openDesc = countOpenSpecDescendants(entry.spec);
      if (openDesc > 0) {
        runtime("open-descendants", "item has open descendants", {
          verb: "add",
          title: entry.spec.title,
          openCount: openDesc
        });
      }
      const openPres = entry.after.map((k) => metaByKey.get(k)).filter((p) => p && p.status !== "done");
      if (openPres.length > 0) {
        runtime("open-prerequisites", "item has open prerequisites", {
          verb: "add",
          title: entry.spec.title,
          openCount: openPres.length,
          prerequisites: openPres.map((p) => ({
            key: p.key,
            path: p.existing ? _pathOf(doc.items, p.existing) : null,
            title: p.title
          }))
        });
      }
    }
    const ops = [];
    for (const entry of entries) {
      const { spec } = entry;
      const history = [{ timestamp: at, by, kind: "created" }];
      if (spec.status === "in_progress" || spec.status === "done") {
        history.push({ timestamp: at, by, kind: "status", to: spec.status });
      }
      if (spec.paused) {
        history.push({ timestamp: at, by, kind: "paused", paused: true });
      }
      for (const text of spec.notes) {
        history.push({ timestamp: at, by, kind: "note", text });
      }
      const item = {
        key: entry.key,
        parentKey: entry.parentKey,
        title: spec.title,
        ...spec.description !== void 0 ? { description: spec.description } : {},
        status: spec.status,
        ...spec.paused ? { paused: true } : {},
        createdAt: at,
        createdBy: by,
        lastChangedBy: by,
        lastChangedAt: at,
        history,
        ...entry.after.length ? { after: entry.after } : {},
        ...spec.attachments.length ? { attachments: spec.attachments } : {}
      };
      if (entry.isRoot) {
        if (entry.rootIndex === 0) {
          ops.push(placement ? { type: "add", item, placement: { kind: placement.kind, anchor: placement.anchor.key } } : { type: "add", item, parentKey: null, position: "end" });
        } else {
          ops.push({ type: "add", item, placement: { kind: "after", anchor: rootEntries[entry.rootIndex - 1].key } });
        }
      } else {
        ops.push({ type: "add", item, parentKey: entry.parentKey, position: "end" });
      }
    }
    ops.push(recordCollaboratorOp(by, opts));
    const hasRefs = refToKey.size > 0;
    const rootKeys = rootEntries.map((r) => r.key);
    return {
      ops,
      result: (after) => ({
        ...buildAddView(after, rootKeys),
        addedKeys,
        ...hasRefs ? { refs } : {}
      })
    };
  });
}
async function verbMove(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "move");
  if (!opts.placement) usage("placement-missing", "move requires a placement", { verb: "move" });
  return runTransaction(noggin, ctx, (doc) => {
    const target = requiredTarget(doc, opts, "move");
    const placement = resolvePlacement(doc, opts.placement, "move");
    const { kind } = placement;
    const ops = [{ type: "move", key: target.key, placement: { kind, anchor: placement.anchor.key } }];
    const projected = projectOps(doc, ops).items;
    assertNoLinkLoop(projected, "move");
    const fromParent = target.parentKey ?? null;
    const fromIndex = _childrenOf(doc.items, fromParent).findIndex((s) => s.key === target.key);
    const movedEntry = findByKey(projected, target.key);
    const toParent = movedEntry ? movedEntry.parentKey ?? null : fromParent;
    const toIndex = _childrenOf(projected, toParent).findIndex((s) => s.key === target.key);
    const moved = toParent !== fromParent || toIndex !== fromIndex;
    const at = nowIso(ctx);
    const moveOps = moved && !isLinkEntry(target) ? withStamps([
      ...ops,
      {
        type: "history",
        key: target.key,
        entry: {
          timestamp: at,
          by,
          kind: "moved",
          fromParentKey: fromParent,
          toParentKey: toParent,
          fromPosition: fromIndex + 1,
          toPosition: toIndex + 1
        }
      }
    ], by, at) : ops;
    return {
      ops: [...moveOps, recordCollaboratorOp(by, opts)],
      result: (after) => buildView(after, findByKey(after.items, target.key), {})
    };
  });
}
function resolveItemKey(doc, key, verb) {
  return itemOf(doc.items, resolveKey(doc, key, verb));
}
function prerequisiteKeysOption(value, name) {
  if (value === void 0) return [];
  if (!Array.isArray(value) || !value.every((k) => typeof k === "string" && k)) {
    usage("option-misused", `${name} must be a list of keys`, { verb: "edit", option: name });
  }
  return value;
}
async function verbDone(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "done");
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, "done"));
    const at = nowIso(ctx);
    return {
      ops: [
        ...withStamps(buildCloseOps(doc, target, opts, "done", at, by), by, at),
        recordCollaboratorOp(by, opts)
      ],
      result: (after) => buildView(after, findByKey(after.items, target.key), {})
    };
  });
}
function addAttachmentsOption(value, verb = "edit", option = "addAttachments") {
  if (value === void 0) return [];
  if (!Array.isArray(value)) {
    usage("option-misused", `${option} must be a list of targets or attachments`, { verb, option });
  }
  return value.map((entry) => {
    if (typeof entry === "string") {
      const normalized2 = normalizeAttachment({ target: entry }, "option-misused", { verb, option });
      return { ...normalized2, hasLabel: false };
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      usage("option-misused", `${option} entries must be strings or { target, label? } objects`, { verb, option });
    }
    const normalized = normalizeAttachment(entry, "option-misused", { verb, option });
    return { ...normalized, hasLabel: Object.prototype.hasOwnProperty.call(entry, "label") && entry.label !== void 0 };
  });
}
function removeAttachmentsOption(value) {
  if (value === void 0) return [];
  if (!Array.isArray(value) || !value.every((t) => typeof t === "string" && t.trim() !== "")) {
    usage("option-misused", "removeAttachments must be a list of non-empty target strings", { verb: "edit", option: "removeAttachments" });
  }
  return value.map((t) => t.trim());
}
async function verbEdit(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "edit");
  const hasStatus = opts.status !== void 0;
  if (hasStatus && !STATUSES.includes(opts.status)) {
    usage("option-misused", "status must be draft, pending, in_progress, or done", { verb: "edit", option: "status" });
  }
  const hasPaused = typeof opts.paused === "boolean";
  const hasArchived = typeof opts.archived === "boolean";
  const rawTitle = opts.title;
  const hasTitle = typeof rawTitle === "string" && rawTitle.trim() !== "";
  if (hasTitle) requireOneLineTitle(rawTitle.trim(), "edit");
  const hasDescription = opts.description !== void 0;
  const nextDescription = hasDescription ? normalizeDescription(opts.description, "option-misused", { verb: "edit", option: "description" }) : void 0;
  const addKeys = prerequisiteKeysOption(opts.addPrerequisites, "addPrerequisites");
  const removeKeysOpt = prerequisiteKeysOption(opts.removePrerequisites, "removePrerequisites");
  const hasPrerequisites = addKeys.length > 0 || removeKeysOpt.length > 0;
  const addAttsOpt = addAttachmentsOption(opts.addAttachments);
  const removeAttsOpt = removeAttachmentsOption(opts.removeAttachments);
  const hasAttachments = addAttsOpt.length > 0 || removeAttsOpt.length > 0;
  if (!hasStatus && !hasPaused && !hasArchived && !hasTitle && !hasDescription && !hasPrerequisites && !hasAttachments) {
    usage("nothing-to-edit", "edit requires at least one of status, paused, archived, title, description, prerequisites, attachments", { verb: "edit" });
  }
  const closing = opts.status === "done";
  const archiving = opts.archived === true;
  if (!closing && !archiving && opts.force === true) {
    usage("option-misused", "force option only applies when closing or archiving an item", { verb: "edit" });
  }
  if (!closing && opts.closeAll === true) {
    usage("option-misused", "close-all option only applies when closing an item", { verb: "edit" });
  }
  if (!hasArchived && opts.subtree === true) {
    usage("option-misused", "subtree option only applies when archiving or unarchiving an item", { verb: "edit" });
  }
  if (closing && opts.paused === true) {
    usage("option-misused", "a done item cannot be paused", { verb: "edit", option: "paused" });
  }
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, "edit"));
    const ops = [];
    const at = nowIso(ctx);
    const pushHistory = (entry) => ops.push({ type: "history", key: target.key, entry: { timestamp: at, by, ...entry } });
    let afterKeys = afterKeysOf(target);
    if (hasPrerequisites) {
      const removeKeys = new Set(removeKeysOpt.map((k) => resolveItemKey(doc, k, "edit").key));
      const next = afterKeys.filter((k) => !removeKeys.has(k));
      for (const k of addKeys) {
        const pre = resolveItemKey(doc, k, "edit");
        if (pre.key === target.key || waitsOn(doc.items, pre.key, target.key)) {
          runtime("cycle", "prerequisites cannot form a loop", {
            verb: "edit",
            path: _pathOf(doc.items, target),
            title: target.title,
            prerequisite: true,
            prerequisitePath: _pathOf(doc.items, pre),
            prerequisiteTitle: pre.title
          });
        }
        if (!next.includes(pre.key)) next.push(pre.key);
      }
      if (next.length !== afterKeys.length || next.some((k, i) => k !== afterKeys[i])) {
        const prevSet = new Set(afterKeys);
        const nextSet = new Set(next);
        const added = next.filter((k) => !prevSet.has(k));
        const removed = afterKeys.filter((k) => !nextSet.has(k));
        ops.push({ type: "set", key: target.key, patch: { after: next } });
        pushHistory({
          kind: "prerequisites",
          ...added.length ? { added } : {},
          ...removed.length ? { removed } : {}
        });
      }
      afterKeys = next;
    }
    if (hasAttachments) {
      const prev = attachmentsOf(target);
      const removeSet = new Set(removeAttsOpt);
      const next = cloneAttachments(prev).filter((a) => !removeSet.has(a.target));
      for (const incoming of addAttsOpt) {
        const idx = next.findIndex((a) => a.target === incoming.target);
        if (idx === -1) {
          next.push(incoming.label !== void 0 ? { target: incoming.target, label: incoming.label } : { target: incoming.target });
        } else if (incoming.hasLabel) {
          next[idx] = incoming.label !== void 0 ? { target: incoming.target, label: incoming.label } : { target: incoming.target };
        }
      }
      if (!attachmentsEqual(prev, next)) {
        const prevTargets = new Set(prev.map((a) => a.target));
        const nextTargets = new Set(next.map((a) => a.target));
        const added = next.filter((a) => !prevTargets.has(a.target)).map((a) => a.target);
        const removed = prev.filter((a) => !nextTargets.has(a.target)).map((a) => a.target);
        ops.push({ type: "set", key: target.key, patch: { attachments: next } });
        pushHistory({
          kind: "attachments",
          ...added.length ? { added } : {},
          ...removed.length ? { removed } : {}
        });
      }
    }
    if (closing) {
      ops.push(...buildCloseOps(doc, target, opts, "edit", at, by, afterKeys));
    } else if (hasStatus && opts.status !== target.status) {
      ops.push({ type: "set", key: target.key, patch: { status: opts.status } });
      pushHistory({ kind: "status", from: target.status, to: opts.status });
    }
    if (hasPaused && !closing) {
      if (opts.paused && !target.paused) {
        if (!hasStatus && isDone(target)) {
          usage("option-misused", "a done item cannot be paused", { verb: "edit", option: "paused", path: _pathOf(doc.items, target), title: target.title });
        }
        ops.push({ type: "set", key: target.key, patch: { paused: true } });
        pushHistory({ kind: "paused", paused: true });
      } else if (!opts.paused && target.paused) {
        ops.push({ type: "set", key: target.key, patch: { paused: false } });
        pushHistory({ kind: "paused", paused: false });
      }
    }
    if (hasArchived) {
      if (opts.archived) {
        const unarchived = collectDescendants(doc.items, target).filter((d) => !isLinkEntry(d) && !isArchived(d));
        if (unarchived.length > 0 && opts.subtree !== true && opts.force !== true) {
          runtime("unarchived-descendants", "item has unarchived descendants", {
            verb: "edit",
            path: _pathOf(doc.items, target),
            title: target.title,
            unarchivedCount: unarchived.length
          });
        }
        if (opts.subtree === true) {
          for (const d of unarchived) {
            ops.push({ type: "set", key: d.key, patch: { archived: true } });
            ops.push({ type: "history", key: d.key, entry: { timestamp: at, by, kind: "archived", archived: true } });
          }
        }
        if (!target.archived) {
          ops.push({ type: "set", key: target.key, patch: { archived: true } });
          pushHistory({ kind: "archived", archived: true });
        }
      } else {
        if (opts.subtree === true) {
          const archivedKids = collectDescendants(doc.items, target).filter((d) => !isLinkEntry(d) && isArchived(d));
          for (const d of archivedKids) {
            ops.push({ type: "set", key: d.key, patch: { archived: false } });
            ops.push({ type: "history", key: d.key, entry: { timestamp: at, by, kind: "archived", archived: false } });
          }
        }
        if (target.archived) {
          ops.push({ type: "set", key: target.key, patch: { archived: false } });
          pushHistory({ kind: "archived", archived: false });
        }
      }
    }
    if (hasTitle) {
      const next = rawTitle.toString().trim();
      if (target.title !== next) {
        ops.push({ type: "set", key: target.key, patch: { title: next } });
        pushHistory({ kind: "renamed", from: target.title, to: next });
      }
    }
    if (hasDescription) {
      const prevDesc = target.description ?? void 0;
      if (prevDesc !== nextDescription) {
        ops.push({ type: "set", key: target.key, patch: { description: nextDescription ?? "" } });
        pushHistory({ kind: "description" });
      }
    }
    const finalOps = ops.length > 0 ? withStamps(ops, by, at) : [];
    return {
      ops: [...finalOps, recordCollaboratorOp(by, opts)],
      result: (after) => buildView(after, findByKey(after.items, target.key), {})
    };
  });
}
function stateFilterOption(value, name) {
  if (value === void 0) return null;
  if (!Array.isArray(value) || !value.every((s) => typeof s === "string" && ITEM_STATES.includes(s))) {
    usage("option-misused", `${name} must be a list of states (${ITEM_STATES.join(", ")})`, { verb: "show", option: name });
  }
  return new Set(value);
}
function filterViewByState(view, includeSet, excludeSet) {
  if (!view || !includeSet && (!excludeSet || excludeSet.size === 0)) return view;
  const matches = (node) => {
    const s = itemStateOf(node);
    if (includeSet && !includeSet.has(s)) return false;
    if (excludeSet && excludeSet.has(s)) return false;
    return true;
  };
  const walk = (nodes) => {
    const out = [];
    for (const node of nodes) {
      const hasChildren = Array.isArray(node.children);
      const children = hasChildren ? walk(node.children) : void 0;
      const keepSelf = view.targetKey !== null && node.key === view.targetKey || matches(node);
      if (keepSelf || children && children.length > 0) {
        out.push(hasChildren ? { ...node, children } : node);
      }
    }
    return out;
  };
  return { ...view, items: walk(view.items) };
}
async function verbShow(noggin, opts = {}, ctx) {
  const by = typeof opts.by === "string" ? opts.by.trim() : "";
  const hasKey = opts.key !== void 0 && opts.key !== null && opts.key !== "";
  const includeStates = stateFilterOption(opts.includeStates, "includeStates");
  const excludeStates = stateFilterOption(opts.excludeStates, "excludeStates");
  const viewOpts = {
    includeChildren: opts.includeChildren !== false,
    withSiblings: opts.withSiblings === true,
    withDescendants: opts.withDescendants === true
  };
  const shape = (view) => filterViewByState(view, includeStates, excludeStates);
  if (noggin.readOnly) {
    const snap = nogginSnapshot(noggin);
    if (!hasKey) return shape(buildTreeView(snap));
    return shape(buildView(snap, resolveKey(snap, opts.key, "show"), viewOpts));
  }
  return runTransaction(noggin, ctx, (doc) => {
    const resolvedEntry = hasKey ? resolveKey(doc, opts.key, "show") : null;
    const resolvedKey = resolvedEntry ? resolvedEntry.key : null;
    const ops = [];
    if (by) {
      const existing = doc.collaborators?.find((c) => c.id === by);
      const name = cleanCollaboratorName(opts.byName);
      const isUnchanged = existing && !existing.archived && (!name || existing.name === name);
      if (!isUnchanged) ops.push(recordCollaboratorOp(by, opts));
    }
    return {
      ops,
      result: (after) => shape(
        resolvedKey === null ? buildTreeView(after) : buildView(after, findByKey(after.items, resolvedKey), viewOpts)
      )
    };
  });
}
async function verbNote(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "note");
  const text = (opts.text || "").toString().trim();
  if (!text) usage("text-required", "note text required", { verb: "note" });
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, "note"));
    const at = nowIso(ctx);
    return {
      ops: [
        ...withStamps([{
          type: "history",
          key: target.key,
          entry: { timestamp: at, by, kind: "note", text }
        }], by, at),
        recordCollaboratorOp(by, opts)
      ],
      result: (after) => buildView(after, findByKey(after.items, target.key), {})
    };
  });
}
async function verbSetTitle(noggin, opts = {}, ctx) {
  if (typeof opts.title !== "string") usage("title-required", "title text required", { verb: "setTitle" });
  const trimmed = opts.title.trim();
  requireOneLineTitle(trimmed, "setTitle");
  return runTransaction(noggin, ctx, () => ({
    ops: [{ type: "setTitle", title: trimmed }],
    result: (after) => ({ title: after.title || "" })
  }));
}
async function verbSetInstructions(noggin, opts = {}, ctx) {
  if (typeof opts.text !== "string") usage("text-required", "instructions text required", { verb: "setInstructions" });
  if (opts.append && !opts.text.trim()) {
    usage("text-required", "instructions text required", { verb: "setInstructions" });
  }
  return runTransaction(noggin, ctx, (doc) => {
    let text = opts.text;
    if (opts.append) {
      const current = (doc.instructions || "").replace(/\s+$/, "");
      text = current ? `${current}

${text}` : text;
    } else if (!text.trim()) {
      text = "";
    }
    return {
      ops: [{ type: "setInstructions", text }],
      result: (after) => ({ instructions: after.instructions || "" })
    };
  });
}
async function verbSetSkill(noggin, opts = {}, ctx) {
  const skill = normalizeSkillEntry(
    { name: opts.name, description: opts.description, scope: opts.scope, appliesTo: opts.appliesTo, body: opts.body },
    "invalid-skill",
    { verb: "setSkill" },
    { defaultScope: "noggin" }
  );
  let renameFrom;
  if (opts.renameFrom !== void 0) {
    if (typeof opts.renameFrom !== "string" || !opts.renameFrom.trim()) {
      usage("invalid-skill", "renameFrom must be a non-empty string when provided", { verb: "setSkill" });
    }
    renameFrom = opts.renameFrom.trim();
  }
  return runTransaction(noggin, ctx, () => ({
    ops: [{ type: "setSkill", skill, ...renameFrom ? { renameFrom } : {} }],
    result: (after) => ({ skill, skills: cloneSkills(after.skills) })
  }));
}
async function verbDeleteSkill(noggin, opts = {}, ctx) {
  const name = typeof opts.name === "string" ? opts.name.trim() : "";
  if (!name) usage("invalid-skill", "skill name required", { verb: "deleteSkill" });
  return runTransaction(noggin, ctx, (doc) => {
    const needle = name.toLowerCase();
    const existing = (doc.skills || []).find((s) => s.name.toLowerCase() === needle);
    if (!existing) {
      runtime("skill-not-found", `no skill named '${name}'`, { verb: "deleteSkill", name });
    }
    return {
      ops: [{ type: "deleteSkill", name: existing.name }],
      result: (after) => ({ deleted: existing.name, skills: cloneSkills(after.skills) })
    };
  });
}
async function verbArchiveCollaborator(noggin, opts = {}, ctx) {
  const id = typeof opts.id === "string" ? opts.id.trim() : "";
  if (!id) usage("id-required", "collaborator id required", { verb: "archiveCollaborator" });
  if (opts.archived !== void 0 && typeof opts.archived !== "boolean") {
    usage("invalid-option", "archived must be a boolean", { verb: "archiveCollaborator" });
  }
  const archived = opts.archived ?? true;
  return runTransaction(noggin, ctx, (doc) => {
    const existing = Array.isArray(doc.collaborators) ? doc.collaborators.find((c) => c.id === id) : void 0;
    if (!existing || Boolean(existing.archived) === archived) {
      return { ops: [], result: () => ({ id, archived, changed: false }) };
    }
    return {
      ops: [{ type: "archiveCollaborator", id, archived }],
      result: () => ({ id, archived, changed: true })
    };
  });
}
async function verbSetCollaboratorAppearance(noggin, opts = {}, ctx) {
  const id = typeof opts.id === "string" ? opts.id.trim() : "";
  if (!id) usage("id-required", "collaborator id required", { verb: "setCollaboratorAppearance" });
  const hasColor = opts.color !== void 0;
  const hasIcon = opts.icon !== void 0;
  if (!hasColor && !hasIcon) {
    usage("invalid-option", "color or icon is required", { verb: "setCollaboratorAppearance" });
  }
  if (hasColor && opts.color !== null && opts.color !== "default" && (!Number.isInteger(opts.color) || opts.color < 0)) {
    usage("invalid-option", 'color must be a non-negative integer, null, or "default"', { verb: "setCollaboratorAppearance" });
  }
  if (hasIcon && opts.icon !== null && (typeof opts.icon !== "string" || !COLLABORATOR_ICON_SET.has(opts.icon))) {
    usage("invalid-option", "icon must be a valid collaborator icon or null", { verb: "setCollaboratorAppearance", icon: opts.icon });
  }
  return runTransaction(noggin, ctx, (doc) => {
    const existing = Array.isArray(doc.collaborators) ? doc.collaborators.find((c) => c.id === id) : void 0;
    if (!existing) {
      return { ops: [], result: () => ({ id, color: null, changed: false }) };
    }
    const nextColor = !hasColor ? existing.color : opts.color === "default" ? defaultCollaboratorColor(id, doc.collaborators.filter((c) => c.id !== id)) : opts.color;
    const nextIcon = !hasIcon ? existing.icon : opts.icon === null ? void 0 : opts.icon;
    if (nextColor === existing.color && nextIcon === existing.icon) {
      return {
        ops: [],
        result: () => ({
          id,
          color: existing.color,
          ...existing.icon ? { icon: existing.icon } : {},
          changed: false
        })
      };
    }
    const op = {
      type: "setCollaboratorAppearance",
      id,
      ...hasColor ? { color: nextColor } : {},
      ...hasIcon ? { icon: opts.icon } : {}
    };
    return {
      ops: [op],
      result: () => ({
        id,
        color: nextColor,
        ...nextIcon ? { icon: nextIcon } : {},
        changed: true
      })
    };
  });
}
async function verbReplaceCollaborator(noggin, opts = {}, ctx) {
  const verb = "replaceCollaborator";
  const from = typeof opts.from === "string" ? opts.from.trim() : "";
  const to = typeof opts.to === "string" ? opts.to.trim() : "";
  if (!from || !to) usage("id-required", "from and to collaborator ids required", { verb });
  if (from === to) usage("invalid-option", "from and to must be different", { verb });
  const name = cleanCollaboratorName(opts.name);
  return runTransaction(noggin, ctx, (doc) => {
    const has = (record2) => record2.createdBy === from || record2.lastChangedBy === from || (record2.history ?? []).some((entry) => entry.by === from);
    const isUsed = doc.collaborators?.some((c) => c.id === from) || doc.items.some(has) || (doc.deleted ?? []).some(has);
    return {
      ops: isUsed ? [{ type: verb, from, to, ...name ? { name } : {} }] : [],
      result: () => ({ from, to, changed: Boolean(isUsed) })
    };
  });
}
async function verbDelete(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "delete");
  return runTransaction(noggin, ctx, (doc) => {
    const target = requiredTarget(doc, opts, "delete");
    const targetKey = target.key;
    const targetPath = _pathOf(doc.items, target);
    const linked = itemOf(doc.items, target);
    const targetTitle = linked ? linked.title : "";
    const descendants = collectDescendants(doc.items, target);
    if (descendants.length > 0 && opts.recursive !== true) {
      runtime(
        "has-descendants",
        "item has descendants",
        { verb: "delete", path: targetPath, title: targetTitle, descendantCount: descendants.length }
      );
    }
    const at = nowIso(ctx);
    const removeKeys = [target.key, ...descendants.map((d) => d.key)];
    const removed = new Set(removeKeys);
    for (const e of doc.items) {
      if (isLinkEntry(e) && removed.has(e.linkTo) && !removed.has(e.key)) removeKeys.push(e.key);
    }
    const ops = [{ type: "remove", keys: removeKeys }];
    if (isLinkEntry(target)) {
      if (linked && !removed.has(linked.key)) {
        ops.push(...withStamps([{
          type: "history",
          key: linked.key,
          entry: { timestamp: at, by, kind: "unlinked", parentKey: target.parentKey ?? null }
        }], by, at));
      }
    } else if (targetTitle.trim()) {
      const tombstones = [target, ...descendants.filter((d) => !isLinkEntry(d))].map((item) => ({
        ...item,
        lastChangedBy: by,
        lastChangedAt: at,
        history: [...item.history || [], { timestamp: at, by, kind: "deleted" }]
      }));
      ops.push({ type: "recordDeleted", items: tombstones });
    }
    for (const e of doc.items) {
      const after = afterKeysOf(e);
      if (removed.has(e.key) || !after.some((k) => removed.has(k))) continue;
      const dropped = after.filter((k) => removed.has(k));
      const kept = after.filter((k) => !removed.has(k));
      ops.push(...withStamps([
        { type: "set", key: e.key, patch: { after: kept } },
        { type: "history", key: e.key, entry: { timestamp: at, by, kind: "prerequisites", removed: dropped } }
      ], by, at));
    }
    return {
      ops: [...ops, recordCollaboratorOp(by, opts)],
      result: (after) => {
        const parent = target.parentKey ? findByKey(after.items, target.parentKey) : null;
        return {
          deleted: {
            key: targetKey,
            path: targetPath,
            title: targetTitle,
            ...isLinkEntry(target) ? { linkTo: target.linkTo } : {}
          },
          descendantCount: descendants.length,
          view: parent ? buildView(after, parent, {}) : null
        };
      }
    };
  });
}
async function verbRestore(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "restore");
  const key = typeof opts.key === "string" ? opts.key.trim() : "";
  if (!key) usage("key-required", "key required", { verb: "restore" });
  return runTransaction(noggin, ctx, (doc) => {
    const deletedList = doc.deleted ?? EMPTY_DELETED;
    const target = deletedList.find((it) => it.key === key);
    if (!target) runtime("not-found", `deleted item not found: ${key}`, { verb: "restore", key });
    const ordered = [target];
    const restoredKeys = /* @__PURE__ */ new Set([target.key]);
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const candidate of deletedList) {
        if (restoredKeys.has(candidate.key)) continue;
        if (candidate.parentKey && restoredKeys.has(candidate.parentKey)) {
          ordered.push(candidate);
          restoredKeys.add(candidate.key);
          expanded = true;
        }
      }
    }
    const at = nowIso(ctx);
    const liveParent = target.parentKey ? findByKey(doc.items, target.parentKey) : null;
    const rootParentKey = liveParent && !isLinkEntry(liveParent) ? liveParent.key : null;
    const validKeys = /* @__PURE__ */ new Set([
      ...doc.items.filter((e) => !isLinkEntry(e)).map((e) => e.key),
      ...restoredKeys
    ]);
    const ops = [{ type: "removeDeleted", keys: [...restoredKeys] }];
    for (const item of ordered) {
      const parentKey = item.key === target.key ? rootParentKey : item.parentKey;
      const after = afterKeysOf(item).filter((k) => validKeys.has(k) && k !== item.key);
      const history = [...item.history || [], { timestamp: at, by, kind: "restored" }];
      ops.push({
        type: "add",
        parentKey,
        position: "end",
        item: {
          key: item.key,
          parentKey,
          title: item.title,
          ...typeof item.description === "string" && item.description ? { description: item.description } : {},
          status: item.status,
          ...item.paused ? { paused: true } : {},
          ...item.archived ? { archived: true } : {},
          ...createdOf(item),
          lastChangedBy: by,
          lastChangedAt: at,
          history,
          ...after.length ? { after } : {},
          ...attachmentsOf(item).length ? { attachments: cloneAttachments(attachmentsOf(item)) } : {}
        }
      });
    }
    return {
      ops: [...ops, recordCollaboratorOp(by, opts)],
      result: (after) => {
        const live = findByKey(after.items, target.key);
        return {
          restoredKey: target.key,
          restoredCount: ordered.length,
          path: live ? _pathOf(after.items, live) : "",
          title: target.title
        };
      }
    };
  });
}
async function verbCopy(source, dest, opts = {}, ctx) {
  const by = requireBy(opts, "copy");
  if (!source || typeof source.transact !== "function") usage("source-required", "source noggin required", { verb: "copy" });
  if (!dest || typeof dest.transact !== "function") usage("dest-required", "dest noggin required", { verb: "copy" });
  const srcItems = source.items.map(cloneEntry);
  if (srcItems.length === 0) {
    return { copied: 0, mapping: {} };
  }
  const childrenByParent = /* @__PURE__ */ new Map();
  for (const it of srcItems) {
    const parent = it.parentKey ?? null;
    if (!childrenByParent.has(parent)) childrenByParent.set(parent, []);
    childrenByParent.get(parent).push(it);
  }
  const ordered = [];
  function walk(parentKey) {
    const kids = childrenByParent.get(parentKey) || [];
    for (const kid of kids) {
      ordered.push(kid);
      walk(kid.key);
    }
  }
  walk(null);
  const mapping = /* @__PURE__ */ Object.create(null);
  for (const it of ordered) mapping[it.key] = newKey(ctx);
  const at = nowIso(ctx);
  const remapKey = (k) => k && k in mapping ? mapping[k] : k;
  const remapHistory = (entry) => {
    switch (entry.kind) {
      case "moved":
        return {
          ...entry,
          fromParentKey: entry.fromParentKey ? remapKey(entry.fromParentKey) : null,
          toParentKey: entry.toParentKey ? remapKey(entry.toParentKey) : null
        };
      case "prerequisites":
        return {
          ...entry,
          ...entry.added ? { added: entry.added.map(remapKey) } : {},
          ...entry.removed ? { removed: entry.removed.map(remapKey) } : {}
        };
      case "attachments":
        return {
          ...entry,
          ...entry.added ? { added: [...entry.added] } : {},
          ...entry.removed ? { removed: [...entry.removed] } : {}
        };
      case "linked":
      case "unlinked":
        return {
          ...entry,
          parentKey: entry.parentKey ? remapKey(entry.parentKey) : null
        };
      default:
        return { ...entry };
    }
  };
  const ops = ordered.map((it) => {
    const newParentKey = it.parentKey ? mapping[it.parentKey] : null;
    const item = isLinkEntry(it) ? { key: mapping[it.key], parentKey: newParentKey, linkTo: mapping[it.linkTo], createdAt: it.createdAt } : {
      key: mapping[it.key],
      parentKey: newParentKey,
      title: it.title,
      ...typeof it.description === "string" && it.description ? { description: it.description } : {},
      status: it.status,
      ...it.paused ? { paused: true } : {},
      ...it.archived ? { archived: true } : {},
      ...createdOf(it),
      lastChangedBy: by,
      lastChangedAt: at,
      history: (it.history || []).map(remapHistory),
      ...afterKeysOf(it).length ? { after: afterKeysOf(it).map((k) => mapping[k]) } : {},
      ...attachmentsOf(it).length ? { attachments: cloneAttachments(attachmentsOf(it)) } : {}
    };
    return { type: "add", item, parentKey: newParentKey, position: "end" };
  });
  return runTransaction(dest, ctx, () => ({
    ops: [...ops, recordCollaboratorOp(by, opts)],
    result: () => ({ copied: ordered.length, mapping })
  }));
}
async function verbLink(noggin, opts = {}, ctx) {
  const by = requireBy(opts, "link");
  return runTransaction(noggin, ctx, (doc) => {
    const target = itemOf(doc.items, requiredTarget(doc, opts, "link"));
    const placement = resolvePlacement(doc, opts.placement, "link");
    const parentKey = placement ? placementToTarget(doc, placement).parentKey : null;
    const at = nowIso(ctx);
    const link = { key: newKey(ctx), parentKey, linkTo: target.key, createdAt: at };
    const ops = [
      placement ? { type: "add", item: link, placement: { kind: placement.kind, anchor: placement.anchor.key } } : { type: "add", item: link, parentKey: null, position: "end" }
    ];
    assertNoLinkLoop(projectOps(doc, ops).items, "link", link.key);
    const historyOps = withStamps([{
      type: "history",
      key: target.key,
      entry: { timestamp: at, by, kind: "linked", parentKey }
    }], by, at);
    return {
      ops: [...ops, ...historyOps, recordCollaboratorOp(by, opts)],
      result: (after) => buildView(after, findByKey(after.items, link.key), {})
    };
  });
}
function assertNoLinkLoop(items, verb, firstKey) {
  const bad = findLinkLoop(items, firstKey);
  if (!bad) return;
  const target = findByKey(items, bad.linkTo);
  runtime(
    "cycle",
    "a link cannot put an item inside itself",
    { verb, path: _pathOf(items, target), title: target ? target.title : "", link: true }
  );
}
function buildCloseOps(doc, target, opts, verb, at, by, afterKeys = afterKeysOf(target)) {
  const force = opts.force === true;
  const closeAll = opts.closeAll === true;
  const ops = [];
  const ts = at;
  const closing = closeAll ? collectDescendants(doc.items, target).filter((d) => !isLinkEntry(d) && !isDone(d) && !isArchived(d)) : [];
  if (!force && !closeAll) {
    const open = countOpenDescendants(doc.items, target);
    if (open > 0) {
      runtime(
        "open-descendants",
        "item has open descendants",
        { verb, path: _pathOf(doc.items, target), title: target.title, openCount: open }
      );
    }
  }
  if (!force) {
    const closingKeys = /* @__PURE__ */ new Set([target.key, ...closing.map((d) => d.key)]);
    const checks = [...isDone(target) ? [] : [[target, afterKeys]], ...closing.map((d) => [d, afterKeysOf(d)])];
    for (const [item, keys] of checks) {
      const open = keys.map((k) => findByKey(doc.items, k)).filter((p) => p && !isDone(p) && !closingKeys.has(p.key));
      if (open.length > 0) {
        runtime("open-prerequisites", "item has open prerequisites", {
          verb,
          path: _pathOf(doc.items, item),
          title: item.title,
          openCount: open.length,
          prerequisites: open.map((p) => ({ key: p.key, path: _pathOf(doc.items, p), title: p.title }))
        });
      }
    }
  }
  const closePatch = (item) => ({ status: "done", ...item.paused ? { paused: false } : {} });
  for (const d of closing) {
    ops.push({ type: "set", key: d.key, patch: closePatch(d) });
    ops.push({ type: "history", key: d.key, entry: { timestamp: ts, by, kind: "status", from: d.status, to: "done" } });
  }
  if (!isDone(target)) {
    ops.push({ type: "set", key: target.key, patch: closePatch(target) });
    ops.push({ type: "history", key: target.key, entry: { timestamp: ts, by, kind: "status", from: target.status, to: "done" } });
  }
  return ops;
}
function createRegistry() {
  const byScheme = /* @__PURE__ */ new Map();
  return {
    register(provider) {
      if (!provider || typeof provider.scheme !== "string" || !provider.scheme) {
        throw new TypeError("providers.register: provider.scheme (non-empty string) required");
      }
      if (typeof provider.open !== "function") {
        throw new TypeError("providers.register: provider.open function required");
      }
      byScheme.set(provider.scheme, provider);
    },
    unregister(scheme) {
      return byScheme.delete(scheme);
    },
    get(scheme) {
      return byScheme.get(scheme) || null;
    },
    list() {
      return Array.from(byScheme.values()).map((p) => ({ scheme: p.scheme }));
    }
  };
}
var providers = createRegistry();
function parseLocation(s) {
  const m = String(s == null ? "" : s).match(/^([a-z][a-z0-9+.-]*):\/\/(.*)$/i);
  return m ? { scheme: m[1].toLowerCase(), rest: m[2] } : { scheme: null, rest: String(s == null ? "" : s) };
}
var sharedHandles = /* @__PURE__ */ new Map();
async function openNoggin(location, opts) {
  if (!location) {
    throw new NogginError("location required", { code: "no-location", exitCode: 2 });
  }
  const { scheme, rest } = parseLocation(location);
  if (!scheme) {
    usage(
      "no-scheme",
      'openNoggin requires a URI with an explicit scheme (e.g. "file:///path.yaml")',
      { location }
    );
  }
  const provider = providers.get(scheme);
  if (!provider) {
    usage("no-provider", "no provider registered for scheme", { scheme, location });
  }
  const providerOpts = { ...opts, location };
  if (opts && opts.shared === false) {
    const underlying2 = await provider.open(rest, providerOpts);
    return createSharedHandle(underlying2, null, null);
  }
  const canonicalKey = `${scheme}://${rest}`;
  let entry = sharedHandles.get(canonicalKey);
  if (entry) {
    let underlying2;
    try {
      underlying2 = await entry.openPromise;
    } catch (err) {
      throw err;
    }
    entry.refCount++;
    return createSharedHandle(underlying2, entry, canonicalKey);
  }
  const openPromise = provider.open(rest, providerOpts);
  entry = { handle: null, refCount: 1, openPromise };
  sharedHandles.set(canonicalKey, entry);
  let underlying;
  try {
    underlying = await openPromise;
    entry.handle = underlying;
  } catch (err) {
    sharedHandles.delete(canonicalKey);
    throw err;
  }
  return createSharedHandle(underlying, entry, canonicalKey);
}
function createSharedHandle(underlying, entry, key) {
  let disposed = false;
  const subs = /* @__PURE__ */ new Set();
  function track(sub) {
    subs.add(sub);
    return {
      dispose: () => {
        try {
          sub.dispose();
        } catch {
        }
        subs.delete(sub);
      }
    };
  }
  return {
    get items() {
      return underlying.items;
    },
    get roots() {
      return underlying.roots;
    },
    get title() {
      return underlying.title ?? "";
    },
    get instructions() {
      return underlying.instructions;
    },
    get skills() {
      return underlying.skills ?? EMPTY_SKILLS;
    },
    get collaborators() {
      return underlying.collaborators ?? EMPTY_COLLABORATORS;
    },
    get deleted() {
      return underlying.deleted ?? EMPTY_DELETED;
    },
    /** Provider-set descriptor. Surface it on the handle so callers
     *  (UI code, recents lists, tests) don't have to drill through
     *  `describe()` to reach the canonical URL. */
    get location() {
      return underlying.location;
    },
    /** Optional provider flag: when truthy, the provider has declared
     *  the noggin read-only and every `apply()` will reject. Surfaced
     *  here so UIs can gate mutation affordances preemptively rather
     *  than catching errors after the fact. */
    get readOnly() {
      return underlying.readOnly === true;
    },
    /** Optional: where a person can look at what's stored. */
    get sourceUri() {
      return underlying.sourceUri;
    },
    findByKey: (k) => underlying.findByKey(k),
    childrenOf: (k) => underlying.childrenOf(k),
    pathOf: (i) => underlying.pathOf(i),
    resolvePath: (p) => underlying.resolvePath(p),
    tryResolvePath: (p) => underlying.tryResolvePath(p),
    describe: () => underlying.describe(),
    transact(plan, options) {
      if (disposed) {
        return Promise.reject(new NogginError("noggin: handle disposed", { code: "disposed", exitCode: 2 }));
      }
      return underlying.transact(plan, options);
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      for (const s of [...subs]) {
        try {
          s.dispose();
        } catch {
        }
      }
      subs.clear();
      if (entry) {
        entry.refCount--;
        if (entry.refCount <= 0) {
          sharedHandles.delete(key);
          await underlying.dispose();
        }
      } else {
        await underlying.dispose();
      }
    },
    onDidChange(fn) {
      if (disposed) return { dispose: () => {
      } };
      return track(underlying.onDidChange(fn));
    },
    onDidError(fn) {
      if (disposed) return { dispose: () => {
      } };
      return track(underlying.onDidError(fn));
    }
  };
}
function documentsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if ((a.title ?? "") !== (b.title ?? "")) return false;
  if ((a.instructions ?? "") !== (b.instructions ?? "")) return false;
  if (!skillsEqual(a.skills, b.skills)) return false;
  if (!collaboratorsEqual(a.collaborators, b.collaborators)) return false;
  if (!itemListsEqual(a.deleted, b.deleted)) return false;
  if (a.items.length !== b.items.length) return false;
  for (let i = 0; i < a.items.length; i++) {
    if (!itemsEqual(a.items[i], b.items[i])) return false;
  }
  return true;
}
function itemListsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (!itemsEqual(al[i], bl[i])) return false;
  }
  return true;
}
function collaboratorsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  if (al.length !== bl.length) return false;
  for (let i = 0; i < al.length; i++) {
    if (al[i].id !== bl[i].id) return false;
    if ((al[i].name ?? "") !== (bl[i].name ?? "")) return false;
    if (al[i].color !== bl[i].color) return false;
    if ((al[i].icon ?? "") !== (bl[i].icon ?? "")) return false;
    if (Boolean(al[i].archived) !== Boolean(bl[i].archived)) return false;
  }
  return true;
}
function itemsEqual(a, b) {
  if (a === b) return true;
  if (a.key !== b.key) return false;
  if (a.parentKey !== b.parentKey) return false;
  if (a.linkTo !== b.linkTo) return false;
  if (a.title !== b.title) return false;
  if ((a.description ?? "") !== (b.description ?? "")) return false;
  if (a.status !== b.status) return false;
  if (Boolean(a.paused) !== Boolean(b.paused)) return false;
  if (Boolean(a.archived) !== Boolean(b.archived)) return false;
  if (a.createdAt !== b.createdAt) return false;
  if (a.createdBy !== b.createdBy) return false;
  if (a.lastChangedBy !== b.lastChangedBy) return false;
  if (a.lastChangedAt !== b.lastChangedAt) return false;
  if (!keyListsEqual(a.after, b.after)) return false;
  if (!attachmentsEqual(a.attachments, b.attachments)) return false;
  if (!historyEqual(a.history, b.history)) return false;
  return true;
}
function keyListsEqual(a, b) {
  const al = a || [];
  const bl = b || [];
  return al.length === bl.length && al.every((k, i) => k === bl[i]);
}
function freezeHistoryEntry(entry) {
  if (entry.kind === "prerequisites" || entry.kind === "attachments") {
    if (entry.added) Object.freeze(entry.added);
    if (entry.removed) Object.freeze(entry.removed);
  }
  Object.freeze(entry);
}
function freezeAttachments(attachments) {
  if (!Array.isArray(attachments)) return;
  for (const a of attachments) Object.freeze(a);
  Object.freeze(attachments);
}
function freezeDocument(doc) {
  if (Array.isArray(doc.skills)) {
    for (const s of doc.skills) Object.freeze(s);
    Object.freeze(doc.skills);
  }
  if (Array.isArray(doc.collaborators)) {
    for (const c of doc.collaborators) Object.freeze(c);
    Object.freeze(doc.collaborators);
  }
  if (Array.isArray(doc.deleted)) {
    for (const item of doc.deleted) {
      for (const entry of item.history || []) freezeHistoryEntry(entry);
      if (item.history) Object.freeze(item.history);
      if (item.after) Object.freeze(item.after);
      freezeAttachments(item.attachments);
      Object.freeze(item);
    }
    Object.freeze(doc.deleted);
  }
  for (const item of doc.items) {
    for (const entry of item.history || []) freezeHistoryEntry(entry);
    if (item.history) Object.freeze(item.history);
    if (item.after) Object.freeze(item.after);
    freezeAttachments(item.attachments);
    Object.freeze(item);
  }
  Object.freeze(doc.items);
  Object.freeze(doc);
  return doc;
}
function diffDocuments(prev, next) {
  const changes = [];
  const prevItems = prev && prev.items || [];
  const nextItems = next && next.items || [];
  const prevByKey = new Map(prevItems.map((it) => [it.key, it]));
  const nextByKey = new Map(nextItems.map((it) => [it.key, it]));
  function positionIn(items, item) {
    let pos = 0;
    for (const it of items) {
      if ((it.parentKey ?? null) !== (item.parentKey ?? null)) continue;
      if (it.key === item.key) return pos;
      pos++;
    }
    return -1;
  }
  for (const [key] of prevByKey) {
    if (!nextByKey.has(key)) changes.push({ kind: "removed", key });
  }
  for (const [key, nextItem] of nextByKey) {
    const prevItem = prevByKey.get(key);
    if (!prevItem) {
      changes.push({
        kind: "added",
        key,
        parentKey: nextItem.parentKey ?? null,
        position: positionIn(nextItems, nextItem)
      });
      continue;
    }
    const prevParent = prevItem.parentKey ?? null;
    const nextParent = nextItem.parentKey ?? null;
    const prevPos = positionIn(prevItems, prevItem);
    const nextPos = positionIn(nextItems, nextItem);
    if (prevParent !== nextParent || prevPos !== nextPos) {
      changes.push({
        kind: "moved",
        key,
        from: { parentKey: prevParent, position: prevPos },
        to: { parentKey: nextParent, position: nextPos }
      });
    }
    const fields = [];
    if (prevItem.title !== nextItem.title) fields.push("title");
    if ((prevItem.description ?? "") !== (nextItem.description ?? "")) fields.push("description");
    if (prevItem.status !== nextItem.status) fields.push("status");
    if (Boolean(prevItem.paused) !== Boolean(nextItem.paused)) fields.push("paused");
    if (Boolean(prevItem.archived) !== Boolean(nextItem.archived)) fields.push("archived");
    if (!historyEqual(prevItem.history, nextItem.history)) fields.push("history");
    if (!keyListsEqual(prevItem.after, nextItem.after)) fields.push("after");
    if (!attachmentsEqual(prevItem.attachments, nextItem.attachments)) fields.push("attachments");
    if (prevItem.createdBy !== nextItem.createdBy) fields.push("createdBy");
    if (prevItem.lastChangedBy !== nextItem.lastChangedBy) fields.push("lastChangedBy");
    if (prevItem.lastChangedAt !== nextItem.lastChangedAt) fields.push("lastChangedAt");
    if (fields.length) changes.push({ kind: "updated", key, fields });
  }
  if (((prev && prev.title) ?? "") !== ((next && next.title) ?? "")) {
    changes.push({ kind: "title" });
  }
  if (((prev && prev.instructions) ?? "") !== ((next && next.instructions) ?? "")) {
    changes.push({ kind: "instructions" });
  }
  if (!skillsEqual(prev && prev.skills, next && next.skills)) {
    changes.push({ kind: "skills" });
  }
  if (!collaboratorsEqual(prev && prev.collaborators, next && next.collaborators)) {
    changes.push({ kind: "collaborators" });
  }
  if (!itemListsEqual(prev && prev.deleted, next && next.deleted)) {
    changes.push({ kind: "deleted" });
  }
  return changes;
}
function historyEntryEqual(a, b) {
  if (a === b) return true;
  if (a.timestamp !== b.timestamp || a.by !== b.by || a.kind !== b.kind) return false;
  switch (a.kind) {
    case "created":
    case "description":
    case "deleted":
    case "restored":
      return true;
    case "note":
      return a.text === b.text;
    case "status":
      return a.from === b.from && a.to === b.to;
    case "paused":
      return a.paused === b.paused;
    case "archived":
      return a.archived === b.archived;
    case "renamed":
      return a.from === b.from && a.to === b.to;
    case "moved":
      return a.fromParentKey === b.fromParentKey && a.toParentKey === b.toParentKey && a.fromPosition === b.fromPosition && a.toPosition === b.toPosition;
    case "prerequisites":
    case "attachments":
      return keyListsEqual(a.added, b.added) && keyListsEqual(a.removed, b.removed);
    case "linked":
    case "unlinked":
      return a.parentKey === b.parentKey;
    default:
      return false;
  }
}
function historyEqual(a, b) {
  const ah = a || [];
  const bh = b || [];
  if (ah.length !== bh.length) return false;
  for (let i = 0; i < ah.length; i++) {
    if (!historyEntryEqual(ah[i], bh[i])) return false;
  }
  return true;
}

// engine/providers/file.mjs
import fs2 from "node:fs";
import os from "node:os";
import path2 from "node:path";
import url from "node:url";

// engine/node_modules/js-yaml/dist/js-yaml.mjs
var __create2 = Object.create;
var __defProp2 = Object.defineProperty;
var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
var __getOwnPropNames2 = Object.getOwnPropertyNames;
var __getProtoOf2 = Object.getPrototypeOf;
var __hasOwnProp2 = Object.prototype.hasOwnProperty;
var __commonJSMin = (cb, mod) => () => (mod || (cb((mod = { exports: {} }).exports, mod), cb = null), mod.exports);
var __copyProps2 = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames2(from), i = 0, n = keys.length, key; i < n; i++) {
    key = keys[i];
    if (!__hasOwnProp2.call(to, key) && key !== except) __defProp2(to, key, {
      get: ((k) => from[k]).bind(null, key),
      enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable
    });
  }
  return to;
};
var __toESM2 = (mod, isNodeMode, target) => (target = mod != null ? __create2(__getProtoOf2(mod)) : {}, __copyProps2(isNodeMode || !mod || !mod.__esModule ? __defProp2(target, "default", {
  value: mod,
  enumerable: true
}) : target, mod));
var require_common = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  function isNothing(subject) {
    return typeof subject === "undefined" || subject === null;
  }
  function isObject2(subject) {
    return typeof subject === "object" && subject !== null;
  }
  function toArray(sequence) {
    if (Array.isArray(sequence)) return sequence;
    else if (isNothing(sequence)) return [];
    return [sequence];
  }
  function extend2(target, source) {
    if (source) {
      const sourceKeys = Object.keys(source);
      for (let index = 0, length = sourceKeys.length; index < length; index += 1) {
        const key = sourceKeys[index];
        target[key] = source[key];
      }
    }
    return target;
  }
  function repeat(string3, count) {
    let result = "";
    for (let cycle = 0; cycle < count; cycle += 1) result += string3;
    return result;
  }
  function isNegativeZero(number3) {
    return number3 === 0 && Number.NEGATIVE_INFINITY === 1 / number3;
  }
  module.exports.isNothing = isNothing;
  module.exports.isObject = isObject2;
  module.exports.toArray = toArray;
  module.exports.repeat = repeat;
  module.exports.isNegativeZero = isNegativeZero;
  module.exports.extend = extend2;
}));
var require_exception = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  function formatError3(exception, compact) {
    let where = "";
    const message = exception.reason || "(unknown reason)";
    if (!exception.mark) return message;
    if (exception.mark.name) where += 'in "' + exception.mark.name + '" ';
    where += "(" + (exception.mark.line + 1) + ":" + (exception.mark.column + 1) + ")";
    if (!compact && exception.mark.snippet) where += "\n\n" + exception.mark.snippet;
    return message + " " + where;
  }
  function YAMLException2(reason, mark) {
    Error.call(this);
    this.name = "YAMLException";
    this.reason = reason;
    this.mark = mark;
    this.message = formatError3(this, false);
    if (Error.captureStackTrace) Error.captureStackTrace(this, this.constructor);
    else this.stack = (/* @__PURE__ */ new Error()).stack || "";
  }
  YAMLException2.prototype = Object.create(Error.prototype);
  YAMLException2.prototype.constructor = YAMLException2;
  YAMLException2.prototype.toString = function toString(compact) {
    return this.name + ": " + formatError3(this, compact);
  };
  module.exports = YAMLException2;
}));
var require_snippet = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var common = require_common();
  function getLine(buffer, lineStart, lineEnd, position, maxLineLength) {
    let head = "";
    let tail = "";
    const maxHalfLength = Math.floor(maxLineLength / 2) - 1;
    if (position - lineStart > maxHalfLength) {
      head = " ... ";
      lineStart = position - maxHalfLength + head.length;
    }
    if (lineEnd - position > maxHalfLength) {
      tail = " ...";
      lineEnd = position + maxHalfLength - tail.length;
    }
    return {
      str: head + buffer.slice(lineStart, lineEnd).replace(/\t/g, "\u2192") + tail,
      pos: position - lineStart + head.length
    };
  }
  function padStart(string3, max) {
    return common.repeat(" ", max - string3.length) + string3;
  }
  function makeSnippet(mark, options) {
    options = Object.create(options || null);
    if (!mark.buffer) return null;
    if (!options.maxLength) options.maxLength = 79;
    if (typeof options.indent !== "number") options.indent = 1;
    if (typeof options.linesBefore !== "number") options.linesBefore = 3;
    if (typeof options.linesAfter !== "number") options.linesAfter = 2;
    const re = /\r?\n|\r|\0/g;
    const lineStarts = [0];
    const lineEnds = [];
    let match;
    let foundLineNo = -1;
    while (match = re.exec(mark.buffer)) {
      lineEnds.push(match.index);
      lineStarts.push(match.index + match[0].length);
      if (mark.position <= match.index && foundLineNo < 0) foundLineNo = lineStarts.length - 2;
    }
    if (foundLineNo < 0) foundLineNo = lineStarts.length - 1;
    let result = "";
    const lineNoLength = Math.min(mark.line + options.linesAfter, lineEnds.length).toString().length;
    const maxLineLength = options.maxLength - (options.indent + lineNoLength + 3);
    for (let i = 1; i <= options.linesBefore; i++) {
      if (foundLineNo - i < 0) break;
      const line2 = getLine(mark.buffer, lineStarts[foundLineNo - i], lineEnds[foundLineNo - i], mark.position - (lineStarts[foundLineNo] - lineStarts[foundLineNo - i]), maxLineLength);
      result = common.repeat(" ", options.indent) + padStart((mark.line - i + 1).toString(), lineNoLength) + " | " + line2.str + "\n" + result;
    }
    const line = getLine(mark.buffer, lineStarts[foundLineNo], lineEnds[foundLineNo], mark.position, maxLineLength);
    result += common.repeat(" ", options.indent) + padStart((mark.line + 1).toString(), lineNoLength) + " | " + line.str + "\n";
    result += common.repeat("-", options.indent + lineNoLength + 3 + line.pos) + "^\n";
    for (let i = 1; i <= options.linesAfter; i++) {
      if (foundLineNo + i >= lineEnds.length) break;
      const line2 = getLine(mark.buffer, lineStarts[foundLineNo + i], lineEnds[foundLineNo + i], mark.position - (lineStarts[foundLineNo] - lineStarts[foundLineNo + i]), maxLineLength);
      result += common.repeat(" ", options.indent) + padStart((mark.line + i + 1).toString(), lineNoLength) + " | " + line2.str + "\n";
    }
    return result.replace(/\n$/, "");
  }
  module.exports = makeSnippet;
}));
var require_type = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var YAMLException2 = require_exception();
  var TYPE_CONSTRUCTOR_OPTIONS = [
    "kind",
    "multi",
    "resolve",
    "construct",
    "instanceOf",
    "predicate",
    "represent",
    "representName",
    "defaultStyle",
    "styleAliases"
  ];
  var YAML_NODE_KINDS = [
    "scalar",
    "sequence",
    "mapping"
  ];
  function compileStyleAliases(map) {
    const result = {};
    if (map !== null) Object.keys(map).forEach(function(style) {
      map[style].forEach(function(alias) {
        result[String(alias)] = style;
      });
    });
    return result;
  }
  function Type2(tag, options) {
    options = options || {};
    Object.keys(options).forEach(function(name) {
      if (TYPE_CONSTRUCTOR_OPTIONS.indexOf(name) === -1) throw new YAMLException2('Unknown option "' + name + '" is met in definition of "' + tag + '" YAML type.');
    });
    this.options = options;
    this.tag = tag;
    this.kind = options["kind"] || null;
    this.resolve = options["resolve"] || function() {
      return true;
    };
    this.construct = options["construct"] || function(data) {
      return data;
    };
    this.instanceOf = options["instanceOf"] || null;
    this.predicate = options["predicate"] || null;
    this.represent = options["represent"] || null;
    this.representName = options["representName"] || null;
    this.defaultStyle = options["defaultStyle"] || null;
    this.multi = options["multi"] || false;
    this.styleAliases = compileStyleAliases(options["styleAliases"] || null);
    if (YAML_NODE_KINDS.indexOf(this.kind) === -1) throw new YAMLException2('Unknown kind "' + this.kind + '" is specified for "' + tag + '" YAML type.');
  }
  module.exports = Type2;
}));
var require_schema = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var YAMLException2 = require_exception();
  var Type2 = require_type();
  function compileList(schema, name) {
    const result = [];
    schema[name].forEach(function(currentType) {
      let newIndex = result.length;
      result.forEach(function(previousType, previousIndex) {
        if (previousType.tag === currentType.tag && previousType.kind === currentType.kind && previousType.multi === currentType.multi) newIndex = previousIndex;
      });
      result[newIndex] = currentType;
    });
    return result;
  }
  function compileMap() {
    const result = {
      scalar: {},
      sequence: {},
      mapping: {},
      fallback: {},
      multi: {
        scalar: [],
        sequence: [],
        mapping: [],
        fallback: []
      }
    };
    function collectType(type) {
      if (type.multi) {
        result.multi[type.kind].push(type);
        result.multi["fallback"].push(type);
      } else result[type.kind][type.tag] = result["fallback"][type.tag] = type;
    }
    for (let index = 0, length = arguments.length; index < length; index += 1) arguments[index].forEach(collectType);
    return result;
  }
  function Schema2(definition) {
    return this.extend(definition);
  }
  Schema2.prototype.extend = function extend2(definition) {
    let implicit = [];
    let explicit = [];
    if (definition instanceof Type2) explicit.push(definition);
    else if (Array.isArray(definition)) explicit = explicit.concat(definition);
    else if (definition && (Array.isArray(definition.implicit) || Array.isArray(definition.explicit))) {
      if (definition.implicit) implicit = implicit.concat(definition.implicit);
      if (definition.explicit) explicit = explicit.concat(definition.explicit);
    } else throw new YAMLException2("Schema.extend argument should be a Type, [ Type ], or a schema definition ({ implicit: [...], explicit: [...] })");
    implicit.forEach(function(type) {
      if (!(type instanceof Type2)) throw new YAMLException2("Specified list of YAML types (or a single Type object) contains a non-Type object.");
      if (type.loadKind && type.loadKind !== "scalar") throw new YAMLException2("There is a non-scalar type in the implicit list of a schema. Implicit resolving of such types is not supported.");
      if (type.multi) throw new YAMLException2("There is a multi type in the implicit list of a schema. Multi tags can only be listed as explicit.");
    });
    explicit.forEach(function(type) {
      if (!(type instanceof Type2)) throw new YAMLException2("Specified list of YAML types (or a single Type object) contains a non-Type object.");
    });
    const result = Object.create(Schema2.prototype);
    result.implicit = (this.implicit || []).concat(implicit);
    result.explicit = (this.explicit || []).concat(explicit);
    result.compiledImplicit = compileList(result, "implicit");
    result.compiledExplicit = compileList(result, "explicit");
    result.compiledTypeMap = compileMap(result.compiledImplicit, result.compiledExplicit);
    return result;
  };
  module.exports = Schema2;
}));
var require_str = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = new (require_type())("tag:yaml.org,2002:str", {
    kind: "scalar",
    construct: function(data) {
      return data !== null ? data : "";
    }
  });
}));
var require_seq = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = new (require_type())("tag:yaml.org,2002:seq", {
    kind: "sequence",
    construct: function(data) {
      return data !== null ? data : [];
    }
  });
}));
var require_map = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = new (require_type())("tag:yaml.org,2002:map", {
    kind: "mapping",
    construct: function(data) {
      return data !== null ? data : {};
    }
  });
}));
var require_failsafe = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = new (require_schema())({ explicit: [
    require_str(),
    require_seq(),
    require_map()
  ] });
}));
var require_null = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var Type2 = require_type();
  function resolveYamlNull(data) {
    if (data === null) return true;
    const max = data.length;
    return max === 1 && data === "~" || max === 4 && (data === "null" || data === "Null" || data === "NULL");
  }
  function constructYamlNull() {
    return null;
  }
  function isNull(object3) {
    return object3 === null;
  }
  module.exports = new Type2("tag:yaml.org,2002:null", {
    kind: "scalar",
    resolve: resolveYamlNull,
    construct: constructYamlNull,
    predicate: isNull,
    represent: {
      canonical: function() {
        return "~";
      },
      lowercase: function() {
        return "null";
      },
      uppercase: function() {
        return "NULL";
      },
      camelcase: function() {
        return "Null";
      },
      empty: function() {
        return "";
      }
    },
    defaultStyle: "lowercase"
  });
}));
var require_bool = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var Type2 = require_type();
  function resolveYamlBoolean(data) {
    if (data === null) return false;
    const max = data.length;
    return max === 4 && (data === "true" || data === "True" || data === "TRUE") || max === 5 && (data === "false" || data === "False" || data === "FALSE");
  }
  function constructYamlBoolean(data) {
    return data === "true" || data === "True" || data === "TRUE";
  }
  function isBoolean(object3) {
    return Object.prototype.toString.call(object3) === "[object Boolean]";
  }
  module.exports = new Type2("tag:yaml.org,2002:bool", {
    kind: "scalar",
    resolve: resolveYamlBoolean,
    construct: constructYamlBoolean,
    predicate: isBoolean,
    represent: {
      lowercase: function(object3) {
        return object3 ? "true" : "false";
      },
      uppercase: function(object3) {
        return object3 ? "TRUE" : "FALSE";
      },
      camelcase: function(object3) {
        return object3 ? "True" : "False";
      }
    },
    defaultStyle: "lowercase"
  });
}));
var require_int = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var common = require_common();
  var Type2 = require_type();
  function isHexCode(c) {
    return c >= 48 && c <= 57 || c >= 65 && c <= 70 || c >= 97 && c <= 102;
  }
  function isOctCode(c) {
    return c >= 48 && c <= 55;
  }
  function isDecCode(c) {
    return c >= 48 && c <= 57;
  }
  function resolveYamlInteger(data) {
    if (data === null) return false;
    const max = data.length;
    let index = 0;
    let hasDigits = false;
    if (!max) return false;
    let ch = data[index];
    if (ch === "-" || ch === "+") ch = data[++index];
    if (ch === "0") {
      if (index + 1 === max) return true;
      ch = data[++index];
      if (ch === "b") {
        index++;
        for (; index < max; index++) {
          ch = data[index];
          if (ch !== "0" && ch !== "1") return false;
          hasDigits = true;
        }
        return hasDigits && Number.isFinite(parseYamlInteger(data));
      }
      if (ch === "x") {
        index++;
        for (; index < max; index++) {
          if (!isHexCode(data.charCodeAt(index))) return false;
          hasDigits = true;
        }
        return hasDigits && Number.isFinite(parseYamlInteger(data));
      }
      if (ch === "o") {
        index++;
        for (; index < max; index++) {
          if (!isOctCode(data.charCodeAt(index))) return false;
          hasDigits = true;
        }
        return hasDigits && Number.isFinite(parseYamlInteger(data));
      }
    }
    for (; index < max; index++) {
      if (!isDecCode(data.charCodeAt(index))) return false;
      hasDigits = true;
    }
    if (!hasDigits) return false;
    return Number.isFinite(parseYamlInteger(data));
  }
  function parseYamlInteger(data) {
    let value = data;
    let sign = 1;
    let ch = value[0];
    if (ch === "-" || ch === "+") {
      if (ch === "-") sign = -1;
      value = value.slice(1);
      ch = value[0];
    }
    if (value === "0") return 0;
    if (ch === "0") {
      if (value[1] === "b") return sign * parseInt(value.slice(2), 2);
      if (value[1] === "x") return sign * parseInt(value.slice(2), 16);
      if (value[1] === "o") return sign * parseInt(value.slice(2), 8);
    }
    return sign * parseInt(value, 10);
  }
  function constructYamlInteger(data) {
    return parseYamlInteger(data);
  }
  function isInteger(object3) {
    return Object.prototype.toString.call(object3) === "[object Number]" && object3 % 1 === 0 && !common.isNegativeZero(object3);
  }
  module.exports = new Type2("tag:yaml.org,2002:int", {
    kind: "scalar",
    resolve: resolveYamlInteger,
    construct: constructYamlInteger,
    predicate: isInteger,
    represent: {
      binary: function(obj) {
        return obj >= 0 ? "0b" + obj.toString(2) : "-0b" + obj.toString(2).slice(1);
      },
      octal: function(obj) {
        return obj >= 0 ? "0o" + obj.toString(8) : "-0o" + obj.toString(8).slice(1);
      },
      decimal: function(obj) {
        return obj.toString(10);
      },
      hexadecimal: function(obj) {
        return obj >= 0 ? "0x" + obj.toString(16).toUpperCase() : "-0x" + obj.toString(16).toUpperCase().slice(1);
      }
    },
    defaultStyle: "decimal",
    styleAliases: {
      binary: [2, "bin"],
      octal: [8, "oct"],
      decimal: [10, "dec"],
      hexadecimal: [16, "hex"]
    }
  });
}));
var require_float = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var common = require_common();
  var Type2 = require_type();
  var YAML_FLOAT_PATTERN = /* @__PURE__ */ new RegExp("^(?:[-+]?(?:[0-9]+)(?:\\.[0-9]*)?(?:[eE][-+]?[0-9]+)?|\\.[0-9]+(?:[eE][-+]?[0-9]+)?|[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))$");
  var YAML_FLOAT_SPECIAL_PATTERN = /* @__PURE__ */ new RegExp("^(?:[-+]?\\.(?:inf|Inf|INF)|\\.(?:nan|NaN|NAN))$");
  function resolveYamlFloat(data) {
    if (data === null) return false;
    if (!YAML_FLOAT_PATTERN.test(data)) return false;
    if (Number.isFinite(parseFloat(data, 10))) return true;
    return YAML_FLOAT_SPECIAL_PATTERN.test(data);
  }
  function constructYamlFloat(data) {
    let value = data.toLowerCase();
    const sign = value[0] === "-" ? -1 : 1;
    if ("+-".indexOf(value[0]) >= 0) value = value.slice(1);
    if (value === ".inf") return sign === 1 ? Number.POSITIVE_INFINITY : Number.NEGATIVE_INFINITY;
    else if (value === ".nan") return NaN;
    return sign * parseFloat(value, 10);
  }
  var SCIENTIFIC_WITHOUT_DOT = /^[-+]?[0-9]+e/;
  function representYamlFloat(object3, style) {
    if (isNaN(object3)) switch (style) {
      case "lowercase":
        return ".nan";
      case "uppercase":
        return ".NAN";
      case "camelcase":
        return ".NaN";
    }
    else if (Number.POSITIVE_INFINITY === object3) switch (style) {
      case "lowercase":
        return ".inf";
      case "uppercase":
        return ".INF";
      case "camelcase":
        return ".Inf";
    }
    else if (Number.NEGATIVE_INFINITY === object3) switch (style) {
      case "lowercase":
        return "-.inf";
      case "uppercase":
        return "-.INF";
      case "camelcase":
        return "-.Inf";
    }
    else if (common.isNegativeZero(object3)) return "-0.0";
    const res = object3.toString(10);
    return SCIENTIFIC_WITHOUT_DOT.test(res) ? res.replace("e", ".e") : res;
  }
  function isFloat(object3) {
    return Object.prototype.toString.call(object3) === "[object Number]" && (object3 % 1 !== 0 || common.isNegativeZero(object3));
  }
  module.exports = new Type2("tag:yaml.org,2002:float", {
    kind: "scalar",
    resolve: resolveYamlFloat,
    construct: constructYamlFloat,
    predicate: isFloat,
    represent: representYamlFloat,
    defaultStyle: "lowercase"
  });
}));
var require_json = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = require_failsafe().extend({ implicit: [
    require_null(),
    require_bool(),
    require_int(),
    require_float()
  ] });
}));
var require_core3 = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = require_json();
}));
var require_timestamp = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var Type2 = require_type();
  var YAML_DATE_REGEXP = /* @__PURE__ */ new RegExp("^([0-9][0-9][0-9][0-9])-([0-9][0-9])-([0-9][0-9])$");
  var YAML_TIMESTAMP_REGEXP = /* @__PURE__ */ new RegExp("^([0-9][0-9][0-9][0-9])-([0-9][0-9]?)-([0-9][0-9]?)(?:[Tt]|[ \\t]+)([0-9][0-9]?):([0-9][0-9]):([0-9][0-9])(?:\\.([0-9]*))?(?:[ \\t]*(Z|([-+])([0-9][0-9]?)(?::([0-9][0-9]))?))?$");
  function resolveYamlTimestamp(data) {
    if (data === null) return false;
    if (YAML_DATE_REGEXP.exec(data) !== null) return true;
    if (YAML_TIMESTAMP_REGEXP.exec(data) !== null) return true;
    return false;
  }
  function constructYamlTimestamp(data) {
    let fraction = 0;
    let delta = null;
    let match = YAML_DATE_REGEXP.exec(data);
    if (match === null) match = YAML_TIMESTAMP_REGEXP.exec(data);
    if (match === null) throw new Error("Date resolve error");
    const year = +match[1];
    const month = +match[2] - 1;
    const day = +match[3];
    if (!match[4]) return new Date(Date.UTC(year, month, day));
    const hour = +match[4];
    const minute = +match[5];
    const second = +match[6];
    if (match[7]) {
      fraction = match[7].slice(0, 3);
      while (fraction.length < 3) fraction += "0";
      fraction = +fraction;
    }
    if (match[9]) {
      const tzHour = +match[10];
      const tzMinute = +(match[11] || 0);
      delta = (tzHour * 60 + tzMinute) * 6e4;
      if (match[9] === "-") delta = -delta;
    }
    const date3 = new Date(Date.UTC(year, month, day, hour, minute, second, fraction));
    if (delta) date3.setTime(date3.getTime() - delta);
    return date3;
  }
  function representYamlTimestamp(object3) {
    return object3.toISOString();
  }
  module.exports = new Type2("tag:yaml.org,2002:timestamp", {
    kind: "scalar",
    resolve: resolveYamlTimestamp,
    construct: constructYamlTimestamp,
    instanceOf: Date,
    represent: representYamlTimestamp
  });
}));
var require_merge = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var Type2 = require_type();
  function resolveYamlMerge(data) {
    return data === "<<" || data === null;
  }
  module.exports = new Type2("tag:yaml.org,2002:merge", {
    kind: "scalar",
    resolve: resolveYamlMerge
  });
}));
var require_binary = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var Type2 = require_type();
  var BASE64_MAP = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=\n\r";
  function resolveYamlBinary(data) {
    if (data === null) return false;
    let bitlen = 0;
    const max = data.length;
    const map = BASE64_MAP;
    for (let idx = 0; idx < max; idx++) {
      const code = map.indexOf(data.charAt(idx));
      if (code > 64) continue;
      if (code < 0) return false;
      bitlen += 6;
    }
    return bitlen % 8 === 0;
  }
  function constructYamlBinary(data) {
    const input = data.replace(/[\r\n=]/g, "");
    const max = input.length;
    const map = BASE64_MAP;
    let bits = 0;
    const result = [];
    for (let idx = 0; idx < max; idx++) {
      if (idx % 4 === 0 && idx) {
        result.push(bits >> 16 & 255);
        result.push(bits >> 8 & 255);
        result.push(bits & 255);
      }
      bits = bits << 6 | map.indexOf(input.charAt(idx));
    }
    const tailbits = max % 4 * 6;
    if (tailbits === 0) {
      result.push(bits >> 16 & 255);
      result.push(bits >> 8 & 255);
      result.push(bits & 255);
    } else if (tailbits === 18) {
      result.push(bits >> 10 & 255);
      result.push(bits >> 2 & 255);
    } else if (tailbits === 12) result.push(bits >> 4 & 255);
    return new Uint8Array(result);
  }
  function representYamlBinary(object3) {
    let result = "";
    let bits = 0;
    const max = object3.length;
    const map = BASE64_MAP;
    for (let idx = 0; idx < max; idx++) {
      if (idx % 3 === 0 && idx) {
        result += map[bits >> 18 & 63];
        result += map[bits >> 12 & 63];
        result += map[bits >> 6 & 63];
        result += map[bits & 63];
      }
      bits = (bits << 8) + object3[idx];
    }
    const tail = max % 3;
    if (tail === 0) {
      result += map[bits >> 18 & 63];
      result += map[bits >> 12 & 63];
      result += map[bits >> 6 & 63];
      result += map[bits & 63];
    } else if (tail === 2) {
      result += map[bits >> 10 & 63];
      result += map[bits >> 4 & 63];
      result += map[bits << 2 & 63];
      result += map[64];
    } else if (tail === 1) {
      result += map[bits >> 2 & 63];
      result += map[bits << 4 & 63];
      result += map[64];
      result += map[64];
    }
    return result;
  }
  function isBinary(obj) {
    return Object.prototype.toString.call(obj) === "[object Uint8Array]";
  }
  module.exports = new Type2("tag:yaml.org,2002:binary", {
    kind: "scalar",
    resolve: resolveYamlBinary,
    construct: constructYamlBinary,
    predicate: isBinary,
    represent: representYamlBinary
  });
}));
var require_omap = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var Type2 = require_type();
  var _hasOwnProperty = Object.prototype.hasOwnProperty;
  var _toString = Object.prototype.toString;
  function resolveYamlOmap(data) {
    if (data === null) return true;
    const objectKeys = [];
    const object3 = data;
    for (let index = 0, length = object3.length; index < length; index += 1) {
      const pair = object3[index];
      let pairHasKey = false;
      if (_toString.call(pair) !== "[object Object]") return false;
      let pairKey;
      for (pairKey in pair) if (_hasOwnProperty.call(pair, pairKey)) if (!pairHasKey) pairHasKey = true;
      else return false;
      if (!pairHasKey) return false;
      if (objectKeys.indexOf(pairKey) === -1) objectKeys.push(pairKey);
      else return false;
    }
    return true;
  }
  function constructYamlOmap(data) {
    return data !== null ? data : [];
  }
  module.exports = new Type2("tag:yaml.org,2002:omap", {
    kind: "sequence",
    resolve: resolveYamlOmap,
    construct: constructYamlOmap
  });
}));
var require_pairs = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var Type2 = require_type();
  var _toString = Object.prototype.toString;
  function resolveYamlPairs(data) {
    if (data === null) return true;
    const object3 = data;
    const result = new Array(object3.length);
    for (let index = 0, length = object3.length; index < length; index += 1) {
      const pair = object3[index];
      if (_toString.call(pair) !== "[object Object]") return false;
      const keys = Object.keys(pair);
      if (keys.length !== 1) return false;
      result[index] = [keys[0], pair[keys[0]]];
    }
    return true;
  }
  function constructYamlPairs(data) {
    if (data === null) return [];
    const object3 = data;
    const result = new Array(object3.length);
    for (let index = 0, length = object3.length; index < length; index += 1) {
      const pair = object3[index];
      const keys = Object.keys(pair);
      result[index] = [keys[0], pair[keys[0]]];
    }
    return result;
  }
  module.exports = new Type2("tag:yaml.org,2002:pairs", {
    kind: "sequence",
    resolve: resolveYamlPairs,
    construct: constructYamlPairs
  });
}));
var require_set = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var Type2 = require_type();
  var _hasOwnProperty = Object.prototype.hasOwnProperty;
  function resolveYamlSet(data) {
    if (data === null) return true;
    const object3 = data;
    for (const key in object3) if (_hasOwnProperty.call(object3, key)) {
      if (object3[key] !== null) return false;
    }
    return true;
  }
  function constructYamlSet(data) {
    return data !== null ? data : {};
  }
  module.exports = new Type2("tag:yaml.org,2002:set", {
    kind: "mapping",
    resolve: resolveYamlSet,
    construct: constructYamlSet
  });
}));
var require_default = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  module.exports = require_core3().extend({
    implicit: [require_timestamp(), require_merge()],
    explicit: [
      require_binary(),
      require_omap(),
      require_pairs(),
      require_set()
    ]
  });
}));
var require_loader = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var common = require_common();
  var YAMLException2 = require_exception();
  var makeSnippet = require_snippet();
  var DEFAULT_SCHEMA2 = require_default();
  var _hasOwnProperty = Object.prototype.hasOwnProperty;
  var CONTEXT_FLOW_IN = 1;
  var CONTEXT_FLOW_OUT = 2;
  var CONTEXT_BLOCK_IN = 3;
  var CONTEXT_BLOCK_OUT = 4;
  var CHOMPING_CLIP = 1;
  var CHOMPING_STRIP = 2;
  var CHOMPING_KEEP = 3;
  var PATTERN_NON_PRINTABLE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x84\x86-\x9F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/;
  var PATTERN_NON_ASCII_LINE_BREAKS = /[\x85\u2028\u2029]/;
  var PATTERN_FLOW_INDICATORS = /[,\[\]{}]/;
  var PATTERN_TAG_HANDLE = /^(?:!|!!|![0-9A-Za-z-]+!)$/;
  var PATTERN_TAG_URI = /^(?:!|[^,\[\]{}])(?:%[0-9a-f]{2}|[0-9a-z\-#;/?:@&=+$,_.!~*'()\[\]])*$/i;
  function _class(obj) {
    return Object.prototype.toString.call(obj);
  }
  function isEol(c) {
    return c === 10 || c === 13;
  }
  function isWhiteSpace(c) {
    return c === 9 || c === 32;
  }
  function isWsOrEol(c) {
    return c === 9 || c === 32 || c === 10 || c === 13;
  }
  function isFlowIndicator(c) {
    return c === 44 || c === 91 || c === 93 || c === 123 || c === 125;
  }
  function fromHexCode(c) {
    if (c >= 48 && c <= 57) return c - 48;
    const lc = c | 32;
    if (lc >= 97 && lc <= 102) return lc - 97 + 10;
    return -1;
  }
  function escapedHexLen(c) {
    if (c === 120) return 2;
    if (c === 117) return 4;
    if (c === 85) return 8;
    return 0;
  }
  function fromDecimalCode(c) {
    if (c >= 48 && c <= 57) return c - 48;
    return -1;
  }
  function simpleEscapeSequence(c) {
    switch (c) {
      case 48:
        return "\0";
      case 97:
        return "\x07";
      case 98:
        return "\b";
      case 116:
        return "	";
      case 9:
        return "	";
      case 110:
        return "\n";
      case 118:
        return "\v";
      case 102:
        return "\f";
      case 114:
        return "\r";
      case 101:
        return "\x1B";
      case 32:
        return " ";
      case 34:
        return '"';
      case 47:
        return "/";
      case 92:
        return "\\";
      case 78:
        return "\x85";
      case 95:
        return "\xA0";
      case 76:
        return "\u2028";
      case 80:
        return "\u2029";
      default:
        return "";
    }
  }
  function charFromCodepoint(c) {
    if (c <= 65535) return String.fromCharCode(c);
    return String.fromCharCode((c - 65536 >> 10) + 55296, (c - 65536 & 1023) + 56320);
  }
  function setProperty(object3, key, value) {
    if (key === "__proto__") Object.defineProperty(object3, key, {
      configurable: true,
      enumerable: true,
      writable: true,
      value
    });
    else object3[key] = value;
  }
  var simpleEscapeCheck = new Array(256);
  var simpleEscapeMap = new Array(256);
  for (let i = 0; i < 256; i++) {
    simpleEscapeCheck[i] = simpleEscapeSequence(i) ? 1 : 0;
    simpleEscapeMap[i] = simpleEscapeSequence(i);
  }
  function State(input, options) {
    this.input = input;
    this.filename = options["filename"] || null;
    this.schema = options["schema"] || DEFAULT_SCHEMA2;
    this.onWarning = options["onWarning"] || null;
    this.legacy = options["legacy"] || false;
    this.json = options["json"] || false;
    this.listener = options["listener"] || null;
    this.maxDepth = typeof options["maxDepth"] === "number" ? options["maxDepth"] : 100;
    this.maxMergeSeqLength = typeof options["maxMergeSeqLength"] === "number" ? options["maxMergeSeqLength"] : 20;
    this.implicitTypes = this.schema.compiledImplicit;
    this.typeMap = this.schema.compiledTypeMap;
    this.length = input.length;
    this.position = 0;
    this.line = 0;
    this.lineStart = 0;
    this.lineIndent = 0;
    this.depth = 0;
    this.firstTabInLine = -1;
    this.documents = [];
    this.anchorMapTransactions = [];
  }
  function generateError(state, message) {
    const mark = {
      name: state.filename,
      buffer: state.input.slice(0, -1),
      position: state.position,
      line: state.line,
      column: state.position - state.lineStart
    };
    mark.snippet = makeSnippet(mark);
    return new YAMLException2(message, mark);
  }
  function throwError(state, message) {
    throw generateError(state, message);
  }
  function throwWarning(state, message) {
    if (state.onWarning) state.onWarning.call(null, generateError(state, message));
  }
  function storeAnchor(state, name, value) {
    const transactions = state.anchorMapTransactions;
    if (transactions.length !== 0) {
      const transaction = transactions[transactions.length - 1];
      if (!_hasOwnProperty.call(transaction, name)) transaction[name] = {
        existed: _hasOwnProperty.call(state.anchorMap, name),
        value: state.anchorMap[name]
      };
    }
    state.anchorMap[name] = value;
  }
  function beginAnchorTransaction(state) {
    state.anchorMapTransactions.push(/* @__PURE__ */ Object.create(null));
  }
  function commitAnchorTransaction(state) {
    const transaction = state.anchorMapTransactions.pop();
    const transactions = state.anchorMapTransactions;
    if (transactions.length === 0) return;
    const parent = transactions[transactions.length - 1];
    const names = Object.keys(transaction);
    for (let index = 0, length = names.length; index < length; index += 1) {
      const name = names[index];
      if (!_hasOwnProperty.call(parent, name)) parent[name] = transaction[name];
    }
  }
  function rollbackAnchorTransaction(state) {
    const transaction = state.anchorMapTransactions.pop();
    const names = Object.keys(transaction);
    for (let index = names.length - 1; index >= 0; index -= 1) {
      const entry = transaction[names[index]];
      if (entry.existed) state.anchorMap[names[index]] = entry.value;
      else delete state.anchorMap[names[index]];
    }
  }
  function snapshotState(state) {
    return {
      position: state.position,
      line: state.line,
      lineStart: state.lineStart,
      lineIndent: state.lineIndent,
      firstTabInLine: state.firstTabInLine,
      tag: state.tag,
      anchor: state.anchor,
      kind: state.kind,
      result: state.result
    };
  }
  function restoreState(state, snapshot) {
    state.position = snapshot.position;
    state.line = snapshot.line;
    state.lineStart = snapshot.lineStart;
    state.lineIndent = snapshot.lineIndent;
    state.firstTabInLine = snapshot.firstTabInLine;
    state.tag = snapshot.tag;
    state.anchor = snapshot.anchor;
    state.kind = snapshot.kind;
    state.result = snapshot.result;
  }
  var directiveHandlers = {
    YAML: function handleYamlDirective(state, name, args) {
      if (state.version !== null) throwError(state, "duplication of %YAML directive");
      if (args.length !== 1) throwError(state, "YAML directive accepts exactly one argument");
      const match = /^([0-9]+)\.([0-9]+)$/.exec(args[0]);
      if (match === null) throwError(state, "ill-formed argument of the YAML directive");
      const major = parseInt(match[1], 10);
      const minor = parseInt(match[2], 10);
      if (major !== 1) throwError(state, "unacceptable YAML version of the document");
      state.version = args[0];
      state.checkLineBreaks = minor < 2;
      if (minor !== 1 && minor !== 2) throwWarning(state, "unsupported YAML version of the document");
    },
    TAG: function handleTagDirective(state, name, args) {
      let prefix;
      if (args.length !== 2) throwError(state, "TAG directive accepts exactly two arguments");
      const handle = args[0];
      prefix = args[1];
      if (!PATTERN_TAG_HANDLE.test(handle)) throwError(state, "ill-formed tag handle (first argument) of the TAG directive");
      if (_hasOwnProperty.call(state.tagMap, handle)) throwError(state, 'there is a previously declared suffix for "' + handle + '" tag handle');
      if (!PATTERN_TAG_URI.test(prefix)) throwError(state, "ill-formed tag prefix (second argument) of the TAG directive");
      try {
        prefix = decodeURIComponent(prefix);
      } catch (err) {
        throwError(state, "tag prefix is malformed: " + prefix);
      }
      state.tagMap[handle] = prefix;
    }
  };
  function captureSegment(state, start, end, checkJson) {
    if (start < end) {
      const _result = state.input.slice(start, end);
      if (checkJson) for (let _position = 0, _length2 = _result.length; _position < _length2; _position += 1) {
        const _character = _result.charCodeAt(_position);
        if (!(_character === 9 || _character >= 32 && _character <= 1114111)) throwError(state, "expected valid JSON character");
      }
      else if (PATTERN_NON_PRINTABLE.test(_result)) throwError(state, "the stream contains non-printable characters");
      state.result += _result;
    }
  }
  function mergeMappings(state, destination, source, overridableKeys) {
    if (!common.isObject(source)) throwError(state, "cannot merge mappings; the provided source object is unacceptable");
    const sourceKeys = Object.keys(source);
    for (let index = 0, quantity = sourceKeys.length; index < quantity; index += 1) {
      const key = sourceKeys[index];
      if (!_hasOwnProperty.call(destination, key)) {
        setProperty(destination, key, source[key]);
        overridableKeys[key] = true;
      }
    }
  }
  function storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, startLine, startLineStart, startPos) {
    if (Array.isArray(keyNode)) {
      keyNode = Array.prototype.slice.call(keyNode);
      for (let index = 0, quantity = keyNode.length; index < quantity; index += 1) {
        if (Array.isArray(keyNode[index])) throwError(state, "nested arrays are not supported inside keys");
        if (typeof keyNode === "object" && _class(keyNode[index]) === "[object Object]") keyNode[index] = "[object Object]";
      }
    }
    if (typeof keyNode === "object" && _class(keyNode) === "[object Object]") keyNode = "[object Object]";
    keyNode = String(keyNode);
    if (_result === null) _result = {};
    if (keyTag === "tag:yaml.org,2002:merge") if (Array.isArray(valueNode)) {
      if (valueNode.length > state.maxMergeSeqLength) throwError(state, "merge sequence length exceeded maxMergeSeqLength (" + state.maxMergeSeqLength + ")");
      const seen = /* @__PURE__ */ new Set();
      for (let index = 0, quantity = valueNode.length; index < quantity; index += 1) {
        const src = valueNode[index];
        if (seen.has(src)) continue;
        seen.add(src);
        mergeMappings(state, _result, src, overridableKeys);
      }
    } else mergeMappings(state, _result, valueNode, overridableKeys);
    else {
      if (!state.json && !_hasOwnProperty.call(overridableKeys, keyNode) && _hasOwnProperty.call(_result, keyNode)) {
        state.line = startLine || state.line;
        state.lineStart = startLineStart || state.lineStart;
        state.position = startPos || state.position;
        throwError(state, "duplicated mapping key");
      }
      setProperty(_result, keyNode, valueNode);
      delete overridableKeys[keyNode];
    }
    return _result;
  }
  function readLineBreak(state) {
    const ch = state.input.charCodeAt(state.position);
    if (ch === 10) state.position++;
    else if (ch === 13) {
      state.position++;
      if (state.input.charCodeAt(state.position) === 10) state.position++;
    } else throwError(state, "a line break is expected");
    state.line += 1;
    state.lineStart = state.position;
    state.firstTabInLine = -1;
  }
  function skipSeparationSpace(state, allowComments, checkIndent) {
    let lineBreaks = 0;
    let ch = state.input.charCodeAt(state.position);
    while (ch !== 0) {
      while (isWhiteSpace(ch)) {
        if (ch === 9 && state.firstTabInLine === -1) state.firstTabInLine = state.position;
        ch = state.input.charCodeAt(++state.position);
      }
      if (allowComments && ch === 35) do
        ch = state.input.charCodeAt(++state.position);
      while (ch !== 10 && ch !== 13 && ch !== 0);
      if (isEol(ch)) {
        readLineBreak(state);
        ch = state.input.charCodeAt(state.position);
        lineBreaks++;
        state.lineIndent = 0;
        while (ch === 32) {
          state.lineIndent++;
          ch = state.input.charCodeAt(++state.position);
        }
      } else break;
    }
    if (checkIndent !== -1 && lineBreaks !== 0 && state.lineIndent < checkIndent) throwWarning(state, "deficient indentation");
    return lineBreaks;
  }
  function testDocumentSeparator(state) {
    let _position = state.position;
    let ch = state.input.charCodeAt(_position);
    if ((ch === 45 || ch === 46) && ch === state.input.charCodeAt(_position + 1) && ch === state.input.charCodeAt(_position + 2)) {
      _position += 3;
      ch = state.input.charCodeAt(_position);
      if (ch === 0 || isWsOrEol(ch)) return true;
    }
    return false;
  }
  function writeFoldedLines(state, count) {
    if (count === 1) state.result += " ";
    else if (count > 1) state.result += common.repeat("\n", count - 1);
  }
  function readPlainScalar(state, nodeIndent, withinFlowCollection) {
    let captureStart;
    let captureEnd;
    let hasPendingContent;
    let _line;
    let _lineStart;
    let _lineIndent;
    const _kind = state.kind;
    const _result = state.result;
    let ch = state.input.charCodeAt(state.position);
    if (isWsOrEol(ch) || isFlowIndicator(ch) || ch === 35 || ch === 38 || ch === 42 || ch === 33 || ch === 124 || ch === 62 || ch === 39 || ch === 34 || ch === 37 || ch === 64 || ch === 96) return false;
    if (ch === 63 || ch === 45) {
      const following = state.input.charCodeAt(state.position + 1);
      if (isWsOrEol(following) || withinFlowCollection && isFlowIndicator(following)) return false;
    }
    state.kind = "scalar";
    state.result = "";
    captureStart = captureEnd = state.position;
    hasPendingContent = false;
    while (ch !== 0) {
      if (ch === 58) {
        const following = state.input.charCodeAt(state.position + 1);
        if (isWsOrEol(following) || withinFlowCollection && isFlowIndicator(following)) break;
      } else if (ch === 35) {
        if (isWsOrEol(state.input.charCodeAt(state.position - 1))) break;
      } else if (state.position === state.lineStart && testDocumentSeparator(state) || withinFlowCollection && isFlowIndicator(ch)) break;
      else if (isEol(ch)) {
        _line = state.line;
        _lineStart = state.lineStart;
        _lineIndent = state.lineIndent;
        skipSeparationSpace(state, false, -1);
        if (state.lineIndent >= nodeIndent) {
          hasPendingContent = true;
          ch = state.input.charCodeAt(state.position);
          continue;
        } else {
          state.position = captureEnd;
          state.line = _line;
          state.lineStart = _lineStart;
          state.lineIndent = _lineIndent;
          break;
        }
      }
      if (hasPendingContent) {
        captureSegment(state, captureStart, captureEnd, false);
        writeFoldedLines(state, state.line - _line);
        captureStart = captureEnd = state.position;
        hasPendingContent = false;
      }
      if (!isWhiteSpace(ch)) captureEnd = state.position + 1;
      ch = state.input.charCodeAt(++state.position);
    }
    captureSegment(state, captureStart, captureEnd, false);
    if (state.result) return true;
    state.kind = _kind;
    state.result = _result;
    return false;
  }
  function readSingleQuotedScalar(state, nodeIndent) {
    let captureStart;
    let captureEnd;
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 39) return false;
    state.kind = "scalar";
    state.result = "";
    state.position++;
    captureStart = captureEnd = state.position;
    while ((ch = state.input.charCodeAt(state.position)) !== 0) if (ch === 39) {
      captureSegment(state, captureStart, state.position, true);
      ch = state.input.charCodeAt(++state.position);
      if (ch === 39) {
        captureStart = state.position;
        state.position++;
        captureEnd = state.position;
      } else return true;
    } else if (isEol(ch)) {
      captureSegment(state, captureStart, captureEnd, true);
      writeFoldedLines(state, skipSeparationSpace(state, false, nodeIndent));
      captureStart = captureEnd = state.position;
    } else if (state.position === state.lineStart && testDocumentSeparator(state)) throwError(state, "unexpected end of the document within a single quoted scalar");
    else {
      state.position++;
      if (!isWhiteSpace(ch)) captureEnd = state.position;
    }
    throwError(state, "unexpected end of the stream within a single quoted scalar");
  }
  function readDoubleQuotedScalar(state, nodeIndent) {
    let captureStart;
    let captureEnd;
    let tmp;
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 34) return false;
    state.kind = "scalar";
    state.result = "";
    state.position++;
    captureStart = captureEnd = state.position;
    while ((ch = state.input.charCodeAt(state.position)) !== 0) if (ch === 34) {
      captureSegment(state, captureStart, state.position, true);
      state.position++;
      return true;
    } else if (ch === 92) {
      captureSegment(state, captureStart, state.position, true);
      ch = state.input.charCodeAt(++state.position);
      if (isEol(ch)) skipSeparationSpace(state, false, nodeIndent);
      else if (ch < 256 && simpleEscapeCheck[ch]) {
        state.result += simpleEscapeMap[ch];
        state.position++;
      } else if ((tmp = escapedHexLen(ch)) > 0) {
        let hexLength = tmp;
        let hexResult = 0;
        for (; hexLength > 0; hexLength--) {
          ch = state.input.charCodeAt(++state.position);
          if ((tmp = fromHexCode(ch)) >= 0) hexResult = (hexResult << 4) + tmp;
          else throwError(state, "expected hexadecimal character");
        }
        state.result += charFromCodepoint(hexResult);
        state.position++;
      } else throwError(state, "unknown escape sequence");
      captureStart = captureEnd = state.position;
    } else if (isEol(ch)) {
      captureSegment(state, captureStart, captureEnd, true);
      writeFoldedLines(state, skipSeparationSpace(state, false, nodeIndent));
      captureStart = captureEnd = state.position;
    } else if (state.position === state.lineStart && testDocumentSeparator(state)) throwError(state, "unexpected end of the document within a double quoted scalar");
    else {
      state.position++;
      if (!isWhiteSpace(ch)) captureEnd = state.position;
    }
    throwError(state, "unexpected end of the stream within a double quoted scalar");
  }
  function readFlowCollection(state, nodeIndent) {
    let readNext = true;
    let _line;
    let _lineStart;
    let _pos;
    const _tag = state.tag;
    let _result;
    const _anchor = state.anchor;
    let terminator;
    let isPair;
    let isExplicitPair;
    let isMapping;
    const overridableKeys = /* @__PURE__ */ Object.create(null);
    let keyNode;
    let keyTag;
    let valueNode;
    let ch = state.input.charCodeAt(state.position);
    if (ch === 91) {
      terminator = 93;
      isMapping = false;
      _result = [];
    } else if (ch === 123) {
      terminator = 125;
      isMapping = true;
      _result = {};
    } else return false;
    if (state.anchor !== null) storeAnchor(state, state.anchor, _result);
    ch = state.input.charCodeAt(++state.position);
    while (ch !== 0) {
      skipSeparationSpace(state, true, nodeIndent);
      ch = state.input.charCodeAt(state.position);
      if (ch === terminator) {
        state.position++;
        state.tag = _tag;
        state.anchor = _anchor;
        state.kind = isMapping ? "mapping" : "sequence";
        state.result = _result;
        return true;
      } else if (!readNext) throwError(state, "missed comma between flow collection entries");
      else if (ch === 44) throwError(state, "expected the node content, but found ','");
      keyTag = keyNode = valueNode = null;
      isPair = isExplicitPair = false;
      if (ch === 63) {
        if (isWsOrEol(state.input.charCodeAt(state.position + 1))) {
          isPair = isExplicitPair = true;
          state.position++;
          skipSeparationSpace(state, true, nodeIndent);
        }
      }
      _line = state.line;
      _lineStart = state.lineStart;
      _pos = state.position;
      composeNode(state, nodeIndent, CONTEXT_FLOW_IN, false, true);
      keyTag = state.tag;
      keyNode = state.result;
      skipSeparationSpace(state, true, nodeIndent);
      ch = state.input.charCodeAt(state.position);
      if ((isExplicitPair || state.line === _line) && ch === 58) {
        isPair = true;
        ch = state.input.charCodeAt(++state.position);
        skipSeparationSpace(state, true, nodeIndent);
        composeNode(state, nodeIndent, CONTEXT_FLOW_IN, false, true);
        valueNode = state.result;
      }
      if (isMapping) storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, _line, _lineStart, _pos);
      else if (isPair) _result.push(storeMappingPair(state, null, overridableKeys, keyTag, keyNode, valueNode, _line, _lineStart, _pos));
      else _result.push(keyNode);
      skipSeparationSpace(state, true, nodeIndent);
      ch = state.input.charCodeAt(state.position);
      if (ch === 44) {
        readNext = true;
        ch = state.input.charCodeAt(++state.position);
      } else readNext = false;
    }
    throwError(state, "unexpected end of the stream within a flow collection");
  }
  function readBlockScalar(state, nodeIndent) {
    let folding;
    let chomping = CHOMPING_CLIP;
    let didReadContent = false;
    let detectedIndent = false;
    let textIndent = nodeIndent;
    let emptyLines = 0;
    let atMoreIndented = false;
    let tmp;
    let ch = state.input.charCodeAt(state.position);
    if (ch === 124) folding = false;
    else if (ch === 62) folding = true;
    else return false;
    state.kind = "scalar";
    state.result = "";
    while (ch !== 0) {
      ch = state.input.charCodeAt(++state.position);
      if (ch === 43 || ch === 45) if (CHOMPING_CLIP === chomping) chomping = ch === 43 ? CHOMPING_KEEP : CHOMPING_STRIP;
      else throwError(state, "repeat of a chomping mode identifier");
      else if ((tmp = fromDecimalCode(ch)) >= 0) if (tmp === 0) throwError(state, "bad explicit indentation width of a block scalar; it cannot be less than one");
      else if (!detectedIndent) {
        textIndent = nodeIndent + tmp - 1;
        detectedIndent = true;
      } else throwError(state, "repeat of an indentation width identifier");
      else break;
    }
    if (isWhiteSpace(ch)) {
      do
        ch = state.input.charCodeAt(++state.position);
      while (isWhiteSpace(ch));
      if (ch === 35) do
        ch = state.input.charCodeAt(++state.position);
      while (!isEol(ch) && ch !== 0);
    }
    while (ch !== 0) {
      readLineBreak(state);
      state.lineIndent = 0;
      ch = state.input.charCodeAt(state.position);
      while ((!detectedIndent || state.lineIndent < textIndent) && ch === 32) {
        state.lineIndent++;
        ch = state.input.charCodeAt(++state.position);
      }
      if (!detectedIndent && state.lineIndent > textIndent) textIndent = state.lineIndent;
      if (isEol(ch)) {
        emptyLines++;
        continue;
      }
      if (!detectedIndent && textIndent === 0) throwError(state, "missing indentation for block scalar");
      if (state.lineIndent < textIndent) {
        if (chomping === CHOMPING_KEEP) state.result += common.repeat("\n", didReadContent ? 1 + emptyLines : emptyLines);
        else if (chomping === CHOMPING_CLIP) {
          if (didReadContent) state.result += "\n";
        }
        break;
      }
      if (folding) if (isWhiteSpace(ch)) {
        atMoreIndented = true;
        state.result += common.repeat("\n", didReadContent ? 1 + emptyLines : emptyLines);
      } else if (atMoreIndented) {
        atMoreIndented = false;
        state.result += common.repeat("\n", emptyLines + 1);
      } else if (emptyLines === 0) {
        if (didReadContent) state.result += " ";
      } else state.result += common.repeat("\n", emptyLines);
      else state.result += common.repeat("\n", didReadContent ? 1 + emptyLines : emptyLines);
      didReadContent = true;
      detectedIndent = true;
      emptyLines = 0;
      const captureStart = state.position;
      while (!isEol(ch) && ch !== 0) ch = state.input.charCodeAt(++state.position);
      captureSegment(state, captureStart, state.position, false);
    }
    return true;
  }
  function readBlockSequence(state, nodeIndent) {
    const _tag = state.tag;
    const _anchor = state.anchor;
    const _result = [];
    let detected = false;
    if (state.firstTabInLine !== -1) return false;
    if (state.anchor !== null) storeAnchor(state, state.anchor, _result);
    let ch = state.input.charCodeAt(state.position);
    while (ch !== 0) {
      if (state.firstTabInLine !== -1) {
        state.position = state.firstTabInLine;
        throwError(state, "tab characters must not be used in indentation");
      }
      if (ch !== 45) break;
      if (!isWsOrEol(state.input.charCodeAt(state.position + 1))) break;
      detected = true;
      state.position++;
      if (skipSeparationSpace(state, true, -1)) {
        if (state.lineIndent <= nodeIndent) {
          _result.push(null);
          ch = state.input.charCodeAt(state.position);
          continue;
        }
      }
      const _line = state.line;
      composeNode(state, nodeIndent, CONTEXT_BLOCK_IN, false, true);
      _result.push(state.result);
      skipSeparationSpace(state, true, -1);
      ch = state.input.charCodeAt(state.position);
      if ((state.line === _line || state.lineIndent > nodeIndent) && ch !== 0) throwError(state, "bad indentation of a sequence entry");
      else if (state.lineIndent < nodeIndent) break;
    }
    if (detected) {
      state.tag = _tag;
      state.anchor = _anchor;
      state.kind = "sequence";
      state.result = _result;
      return true;
    }
    return false;
  }
  function readBlockMapping(state, nodeIndent, flowIndent) {
    let allowCompact;
    let _keyLine;
    let _keyLineStart;
    let _keyPos;
    const _tag = state.tag;
    const _anchor = state.anchor;
    const _result = {};
    const overridableKeys = /* @__PURE__ */ Object.create(null);
    let keyTag = null;
    let keyNode = null;
    let valueNode = null;
    let atExplicitKey = false;
    let detected = false;
    if (state.firstTabInLine !== -1) return false;
    if (state.anchor !== null) storeAnchor(state, state.anchor, _result);
    let ch = state.input.charCodeAt(state.position);
    while (ch !== 0) {
      if (!atExplicitKey && state.firstTabInLine !== -1) {
        state.position = state.firstTabInLine;
        throwError(state, "tab characters must not be used in indentation");
      }
      const following = state.input.charCodeAt(state.position + 1);
      const _line = state.line;
      if ((ch === 63 || ch === 58) && isWsOrEol(following)) {
        if (ch === 63) {
          if (atExplicitKey) {
            storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null, _keyLine, _keyLineStart, _keyPos);
            keyTag = keyNode = valueNode = null;
          }
          detected = true;
          atExplicitKey = true;
          allowCompact = true;
        } else if (atExplicitKey) {
          atExplicitKey = false;
          allowCompact = true;
        } else throwError(state, "incomplete explicit mapping pair; a key node is missed; or followed by a non-tabulated empty line");
        state.position += 1;
        ch = following;
      } else {
        _keyLine = state.line;
        _keyLineStart = state.lineStart;
        _keyPos = state.position;
        if (!composeNode(state, flowIndent, CONTEXT_FLOW_OUT, false, true)) break;
        if (state.line === _line) {
          ch = state.input.charCodeAt(state.position);
          while (isWhiteSpace(ch)) ch = state.input.charCodeAt(++state.position);
          if (ch === 58) {
            ch = state.input.charCodeAt(++state.position);
            if (!isWsOrEol(ch)) throwError(state, "a whitespace character is expected after the key-value separator within a block mapping");
            if (atExplicitKey) {
              storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null, _keyLine, _keyLineStart, _keyPos);
              keyTag = keyNode = valueNode = null;
            }
            detected = true;
            atExplicitKey = false;
            allowCompact = false;
            keyTag = state.tag;
            keyNode = state.result;
          } else if (detected) throwError(state, "can not read an implicit mapping pair; a colon is missed");
          else {
            state.tag = _tag;
            state.anchor = _anchor;
            return true;
          }
        } else if (detected) throwError(state, "can not read a block mapping entry; a multiline key may not be an implicit key");
        else {
          state.tag = _tag;
          state.anchor = _anchor;
          return true;
        }
      }
      if (state.line === _line || state.lineIndent > nodeIndent) {
        if (atExplicitKey) {
          _keyLine = state.line;
          _keyLineStart = state.lineStart;
          _keyPos = state.position;
        }
        if (composeNode(state, nodeIndent, CONTEXT_BLOCK_OUT, true, allowCompact)) if (atExplicitKey) keyNode = state.result;
        else valueNode = state.result;
        if (!atExplicitKey) {
          storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, valueNode, _keyLine, _keyLineStart, _keyPos);
          keyTag = keyNode = valueNode = null;
        }
        skipSeparationSpace(state, true, -1);
        ch = state.input.charCodeAt(state.position);
      }
      if ((state.line === _line || state.lineIndent > nodeIndent) && ch !== 0) throwError(state, "bad indentation of a mapping entry");
      else if (state.lineIndent < nodeIndent) break;
    }
    if (atExplicitKey) storeMappingPair(state, _result, overridableKeys, keyTag, keyNode, null, _keyLine, _keyLineStart, _keyPos);
    if (detected) {
      state.tag = _tag;
      state.anchor = _anchor;
      state.kind = "mapping";
      state.result = _result;
    }
    return detected;
  }
  function readTagProperty(state) {
    let isVerbatim = false;
    let isNamed = false;
    let tagHandle;
    let tagName;
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 33) return false;
    if (state.tag !== null) throwError(state, "duplication of a tag property");
    ch = state.input.charCodeAt(++state.position);
    if (ch === 60) {
      isVerbatim = true;
      ch = state.input.charCodeAt(++state.position);
    } else if (ch === 33) {
      isNamed = true;
      tagHandle = "!!";
      ch = state.input.charCodeAt(++state.position);
    } else tagHandle = "!";
    let _position = state.position;
    if (isVerbatim) {
      do
        ch = state.input.charCodeAt(++state.position);
      while (ch !== 0 && ch !== 62);
      if (state.position < state.length) {
        tagName = state.input.slice(_position, state.position);
        ch = state.input.charCodeAt(++state.position);
      } else throwError(state, "unexpected end of the stream within a verbatim tag");
    } else {
      while (ch !== 0 && !isWsOrEol(ch)) {
        if (ch === 33) if (!isNamed) {
          tagHandle = state.input.slice(_position - 1, state.position + 1);
          if (!PATTERN_TAG_HANDLE.test(tagHandle)) throwError(state, "named tag handle cannot contain such characters");
          isNamed = true;
          _position = state.position + 1;
        } else throwError(state, "tag suffix cannot contain exclamation marks");
        ch = state.input.charCodeAt(++state.position);
      }
      tagName = state.input.slice(_position, state.position);
      if (PATTERN_FLOW_INDICATORS.test(tagName)) throwError(state, "tag suffix cannot contain flow indicator characters");
    }
    if (tagName && !PATTERN_TAG_URI.test(tagName)) throwError(state, "tag name cannot contain such characters: " + tagName);
    try {
      tagName = decodeURIComponent(tagName);
    } catch (err) {
      throwError(state, "tag name is malformed: " + tagName);
    }
    if (isVerbatim) state.tag = tagName;
    else if (_hasOwnProperty.call(state.tagMap, tagHandle)) state.tag = state.tagMap[tagHandle] + tagName;
    else if (tagHandle === "!") state.tag = "!" + tagName;
    else if (tagHandle === "!!") state.tag = "tag:yaml.org,2002:" + tagName;
    else throwError(state, 'undeclared tag handle "' + tagHandle + '"');
    return true;
  }
  function readAnchorProperty(state) {
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 38) return false;
    if (state.anchor !== null) throwError(state, "duplication of an anchor property");
    ch = state.input.charCodeAt(++state.position);
    const _position = state.position;
    while (ch !== 0 && !isWsOrEol(ch) && !isFlowIndicator(ch)) ch = state.input.charCodeAt(++state.position);
    if (state.position === _position) throwError(state, "name of an anchor node must contain at least one character");
    state.anchor = state.input.slice(_position, state.position);
    return true;
  }
  function readAlias(state) {
    let ch = state.input.charCodeAt(state.position);
    if (ch !== 42) return false;
    ch = state.input.charCodeAt(++state.position);
    const _position = state.position;
    while (ch !== 0 && !isWsOrEol(ch) && !isFlowIndicator(ch)) ch = state.input.charCodeAt(++state.position);
    if (state.position === _position) throwError(state, "name of an alias node must contain at least one character");
    const alias = state.input.slice(_position, state.position);
    if (!_hasOwnProperty.call(state.anchorMap, alias)) throwError(state, 'unidentified alias "' + alias + '"');
    state.result = state.anchorMap[alias];
    skipSeparationSpace(state, true, -1);
    return true;
  }
  function tryReadBlockMappingFromProperty(state, propertyStart, nodeIndent, flowIndent) {
    const fallbackState = snapshotState(state);
    beginAnchorTransaction(state);
    restoreState(state, propertyStart);
    state.tag = null;
    state.anchor = null;
    state.kind = null;
    state.result = null;
    if (readBlockMapping(state, nodeIndent, flowIndent) && state.kind === "mapping") {
      commitAnchorTransaction(state);
      return true;
    }
    rollbackAnchorTransaction(state);
    restoreState(state, fallbackState);
    return false;
  }
  function composeNode(state, parentIndent, nodeContext, allowToSeek, allowCompact) {
    let allowBlockScalars;
    let allowBlockCollections;
    let indentStatus = 1;
    let atNewLine = false;
    let hasContent = false;
    let propertyStart = null;
    let type;
    let flowIndent;
    let blockIndent;
    if (state.depth >= state.maxDepth) throwError(state, "nesting exceeded maxDepth (" + state.maxDepth + ")");
    state.depth += 1;
    if (state.listener !== null) state.listener("open", state);
    state.tag = null;
    state.anchor = null;
    state.kind = null;
    state.result = null;
    const allowBlockStyles = allowBlockScalars = allowBlockCollections = CONTEXT_BLOCK_OUT === nodeContext || CONTEXT_BLOCK_IN === nodeContext;
    if (allowToSeek) {
      if (skipSeparationSpace(state, true, -1)) {
        atNewLine = true;
        if (state.lineIndent > parentIndent) indentStatus = 1;
        else if (state.lineIndent === parentIndent) indentStatus = 0;
        else if (state.lineIndent < parentIndent) indentStatus = -1;
      }
    }
    if (indentStatus === 1) while (true) {
      const ch = state.input.charCodeAt(state.position);
      const propertyState = snapshotState(state);
      if (atNewLine && (ch === 33 && state.tag !== null || ch === 38 && state.anchor !== null)) break;
      if (!readTagProperty(state) && !readAnchorProperty(state)) break;
      if (propertyStart === null) propertyStart = propertyState;
      if (skipSeparationSpace(state, true, -1)) {
        atNewLine = true;
        allowBlockCollections = allowBlockStyles;
        if (state.lineIndent > parentIndent) indentStatus = 1;
        else if (state.lineIndent === parentIndent) indentStatus = 0;
        else if (state.lineIndent < parentIndent) indentStatus = -1;
      } else allowBlockCollections = false;
    }
    if (allowBlockCollections) allowBlockCollections = atNewLine || allowCompact;
    if (indentStatus === 1 || CONTEXT_BLOCK_OUT === nodeContext) {
      if (CONTEXT_FLOW_IN === nodeContext || CONTEXT_FLOW_OUT === nodeContext) flowIndent = parentIndent;
      else flowIndent = parentIndent + 1;
      blockIndent = state.position - state.lineStart;
      if (indentStatus === 1) if (allowBlockCollections && (readBlockSequence(state, blockIndent) || readBlockMapping(state, blockIndent, flowIndent)) || readFlowCollection(state, flowIndent)) hasContent = true;
      else {
        const ch = state.input.charCodeAt(state.position);
        if (propertyStart !== null && allowBlockStyles && !allowBlockCollections && ch !== 124 && ch !== 62 && tryReadBlockMappingFromProperty(state, propertyStart, propertyStart.position - propertyStart.lineStart, flowIndent)) hasContent = true;
        else if (allowBlockScalars && readBlockScalar(state, flowIndent) || readSingleQuotedScalar(state, flowIndent) || readDoubleQuotedScalar(state, flowIndent)) hasContent = true;
        else if (readAlias(state)) {
          hasContent = true;
          if (state.tag !== null || state.anchor !== null) throwError(state, "alias node should not have any properties");
        } else if (readPlainScalar(state, flowIndent, CONTEXT_FLOW_IN === nodeContext)) {
          hasContent = true;
          if (state.tag === null) state.tag = "?";
        }
        if (state.anchor !== null) storeAnchor(state, state.anchor, state.result);
      }
      else if (indentStatus === 0) hasContent = allowBlockCollections && readBlockSequence(state, blockIndent);
    }
    if (state.tag === null) {
      if (state.anchor !== null) storeAnchor(state, state.anchor, state.result);
    } else if (state.tag === "?") {
      if (state.result !== null && state.kind !== "scalar") throwError(state, 'unacceptable node kind for !<?> tag; it should be "scalar", not "' + state.kind + '"');
      for (let typeIndex = 0, typeQuantity = state.implicitTypes.length; typeIndex < typeQuantity; typeIndex += 1) {
        type = state.implicitTypes[typeIndex];
        if (type.resolve(state.result)) {
          state.result = type.construct(state.result);
          state.tag = type.tag;
          if (state.anchor !== null) storeAnchor(state, state.anchor, state.result);
          break;
        }
      }
    } else if (state.tag !== "!") {
      if (_hasOwnProperty.call(state.typeMap[state.kind || "fallback"], state.tag)) type = state.typeMap[state.kind || "fallback"][state.tag];
      else {
        type = null;
        const typeList = state.typeMap.multi[state.kind || "fallback"];
        for (let typeIndex = 0, typeQuantity = typeList.length; typeIndex < typeQuantity; typeIndex += 1) if (state.tag.slice(0, typeList[typeIndex].tag.length) === typeList[typeIndex].tag) {
          type = typeList[typeIndex];
          break;
        }
      }
      if (!type) throwError(state, "unknown tag !<" + state.tag + ">");
      if (state.result !== null && type.kind !== state.kind) throwError(state, "unacceptable node kind for !<" + state.tag + '> tag; it should be "' + type.kind + '", not "' + state.kind + '"');
      if (!type.resolve(state.result, state.tag)) throwError(state, "cannot resolve a node with !<" + state.tag + "> explicit tag");
      else {
        state.result = type.construct(state.result, state.tag);
        if (state.anchor !== null) storeAnchor(state, state.anchor, state.result);
      }
    }
    if (state.listener !== null) state.listener("close", state);
    state.depth -= 1;
    return state.tag !== null || state.anchor !== null || hasContent;
  }
  function readDocument(state) {
    const documentStart = state.position;
    let hasDirectives = false;
    let ch;
    state.version = null;
    state.checkLineBreaks = state.legacy;
    state.tagMap = /* @__PURE__ */ Object.create(null);
    state.anchorMap = /* @__PURE__ */ Object.create(null);
    while ((ch = state.input.charCodeAt(state.position)) !== 0) {
      skipSeparationSpace(state, true, -1);
      ch = state.input.charCodeAt(state.position);
      if (state.lineIndent > 0 || ch !== 37) break;
      hasDirectives = true;
      ch = state.input.charCodeAt(++state.position);
      let _position = state.position;
      while (ch !== 0 && !isWsOrEol(ch)) ch = state.input.charCodeAt(++state.position);
      const directiveName = state.input.slice(_position, state.position);
      const directiveArgs = [];
      if (directiveName.length < 1) throwError(state, "directive name must not be less than one character in length");
      while (ch !== 0) {
        while (isWhiteSpace(ch)) ch = state.input.charCodeAt(++state.position);
        if (ch === 35) {
          do
            ch = state.input.charCodeAt(++state.position);
          while (ch !== 0 && !isEol(ch));
          break;
        }
        if (isEol(ch)) break;
        _position = state.position;
        while (ch !== 0 && !isWsOrEol(ch)) ch = state.input.charCodeAt(++state.position);
        directiveArgs.push(state.input.slice(_position, state.position));
      }
      if (ch !== 0) readLineBreak(state);
      if (_hasOwnProperty.call(directiveHandlers, directiveName)) directiveHandlers[directiveName](state, directiveName, directiveArgs);
      else throwWarning(state, 'unknown document directive "' + directiveName + '"');
    }
    skipSeparationSpace(state, true, -1);
    if (state.lineIndent === 0 && state.input.charCodeAt(state.position) === 45 && state.input.charCodeAt(state.position + 1) === 45 && state.input.charCodeAt(state.position + 2) === 45) {
      state.position += 3;
      skipSeparationSpace(state, true, -1);
    } else if (hasDirectives) throwError(state, "directives end mark is expected");
    composeNode(state, state.lineIndent - 1, CONTEXT_BLOCK_OUT, false, true);
    skipSeparationSpace(state, true, -1);
    if (state.checkLineBreaks && PATTERN_NON_ASCII_LINE_BREAKS.test(state.input.slice(documentStart, state.position))) throwWarning(state, "non-ASCII line breaks are interpreted as content");
    state.documents.push(state.result);
    if (state.position === state.lineStart && testDocumentSeparator(state)) {
      if (state.input.charCodeAt(state.position) === 46) {
        state.position += 3;
        skipSeparationSpace(state, true, -1);
      }
      return;
    }
    if (state.position < state.length - 1) throwError(state, "end of the stream or a document separator is expected");
  }
  function loadDocuments(input, options) {
    input = String(input);
    options = options || {};
    if (input.length !== 0) {
      if (input.charCodeAt(input.length - 1) !== 10 && input.charCodeAt(input.length - 1) !== 13) input += "\n";
      if (input.charCodeAt(0) === 65279) input = input.slice(1);
    }
    const state = new State(input, options);
    const nullpos = input.indexOf("\0");
    if (nullpos !== -1) {
      state.position = nullpos;
      throwError(state, "null byte is not allowed in input");
    }
    state.input += "\0";
    while (state.input.charCodeAt(state.position) === 32) {
      state.lineIndent += 1;
      state.position += 1;
    }
    while (state.position < state.length - 1) readDocument(state);
    return state.documents;
  }
  function loadAll2(input, iterator, options) {
    if (iterator !== null && typeof iterator === "object" && typeof options === "undefined") {
      options = iterator;
      iterator = null;
    }
    const documents = loadDocuments(input, options);
    if (typeof iterator !== "function") return documents;
    for (let index = 0, length = documents.length; index < length; index += 1) iterator(documents[index]);
  }
  function load2(input, options) {
    const documents = loadDocuments(input, options);
    if (documents.length === 0) return;
    else if (documents.length === 1) return documents[0];
    throw new YAMLException2("expected a single document in the stream, but found more");
  }
  module.exports.loadAll = loadAll2;
  module.exports.load = load2;
}));
var require_dumper = /* @__PURE__ */ __commonJSMin(((exports, module) => {
  var common = require_common();
  var YAMLException2 = require_exception();
  var DEFAULT_SCHEMA2 = require_default();
  var _toString = Object.prototype.toString;
  var _hasOwnProperty = Object.prototype.hasOwnProperty;
  var CHAR_BOM = 65279;
  var CHAR_TAB = 9;
  var CHAR_LINE_FEED = 10;
  var CHAR_CARRIAGE_RETURN = 13;
  var CHAR_SPACE = 32;
  var CHAR_EXCLAMATION = 33;
  var CHAR_DOUBLE_QUOTE = 34;
  var CHAR_SHARP = 35;
  var CHAR_PERCENT = 37;
  var CHAR_AMPERSAND = 38;
  var CHAR_SINGLE_QUOTE = 39;
  var CHAR_ASTERISK = 42;
  var CHAR_COMMA = 44;
  var CHAR_MINUS = 45;
  var CHAR_COLON = 58;
  var CHAR_EQUALS = 61;
  var CHAR_GREATER_THAN = 62;
  var CHAR_QUESTION = 63;
  var CHAR_COMMERCIAL_AT = 64;
  var CHAR_LEFT_SQUARE_BRACKET = 91;
  var CHAR_RIGHT_SQUARE_BRACKET = 93;
  var CHAR_GRAVE_ACCENT = 96;
  var CHAR_LEFT_CURLY_BRACKET = 123;
  var CHAR_VERTICAL_LINE = 124;
  var CHAR_RIGHT_CURLY_BRACKET = 125;
  var ESCAPE_SEQUENCES = {};
  ESCAPE_SEQUENCES[0] = "\\0";
  ESCAPE_SEQUENCES[7] = "\\a";
  ESCAPE_SEQUENCES[8] = "\\b";
  ESCAPE_SEQUENCES[9] = "\\t";
  ESCAPE_SEQUENCES[10] = "\\n";
  ESCAPE_SEQUENCES[11] = "\\v";
  ESCAPE_SEQUENCES[12] = "\\f";
  ESCAPE_SEQUENCES[13] = "\\r";
  ESCAPE_SEQUENCES[27] = "\\e";
  ESCAPE_SEQUENCES[34] = '\\"';
  ESCAPE_SEQUENCES[92] = "\\\\";
  ESCAPE_SEQUENCES[133] = "\\N";
  ESCAPE_SEQUENCES[160] = "\\_";
  ESCAPE_SEQUENCES[8232] = "\\L";
  ESCAPE_SEQUENCES[8233] = "\\P";
  var DEPRECATED_BOOLEANS_SYNTAX = [
    "y",
    "Y",
    "yes",
    "Yes",
    "YES",
    "on",
    "On",
    "ON",
    "n",
    "N",
    "no",
    "No",
    "NO",
    "off",
    "Off",
    "OFF"
  ];
  var DEPRECATED_BASE60_SYNTAX = /^[-+]?[0-9_]+(?::[0-9_]+)+(?:\.[0-9_]*)?$/;
  function compileStyleMap(schema, map) {
    if (map === null) return {};
    const result = {};
    const keys = Object.keys(map);
    for (let index = 0, length = keys.length; index < length; index += 1) {
      let tag = keys[index];
      let style = String(map[tag]);
      if (tag.slice(0, 2) === "!!") tag = "tag:yaml.org,2002:" + tag.slice(2);
      const type = schema.compiledTypeMap["fallback"][tag];
      if (type && _hasOwnProperty.call(type.styleAliases, style)) style = type.styleAliases[style];
      result[tag] = style;
    }
    return result;
  }
  function encodeHex(character) {
    let handle;
    let length;
    const string3 = character.toString(16).toUpperCase();
    if (character <= 255) {
      handle = "x";
      length = 2;
    } else if (character <= 65535) {
      handle = "u";
      length = 4;
    } else if (character <= 4294967295) {
      handle = "U";
      length = 8;
    } else throw new YAMLException2("code point within a string may not be greater than 0xFFFFFFFF");
    return "\\" + handle + common.repeat("0", length - string3.length) + string3;
  }
  var QUOTING_TYPE_SINGLE = 1;
  var QUOTING_TYPE_DOUBLE = 2;
  function State(options) {
    this.schema = options["schema"] || DEFAULT_SCHEMA2;
    this.indent = Math.max(1, options["indent"] || 2);
    this.noArrayIndent = options["noArrayIndent"] || false;
    this.skipInvalid = options["skipInvalid"] || false;
    this.flowLevel = common.isNothing(options["flowLevel"]) ? -1 : options["flowLevel"];
    this.styleMap = compileStyleMap(this.schema, options["styles"] || null);
    this.sortKeys = options["sortKeys"] || false;
    this.lineWidth = options["lineWidth"] || 80;
    this.noRefs = options["noRefs"] || false;
    this.noCompatMode = options["noCompatMode"] || false;
    this.condenseFlow = options["condenseFlow"] || false;
    this.quotingType = options["quotingType"] === '"' ? QUOTING_TYPE_DOUBLE : QUOTING_TYPE_SINGLE;
    this.forceQuotes = options["forceQuotes"] || false;
    this.replacer = typeof options["replacer"] === "function" ? options["replacer"] : null;
    this.implicitTypes = this.schema.compiledImplicit;
    this.explicitTypes = this.schema.compiledExplicit;
    this.tag = null;
    this.result = "";
    this.duplicates = [];
    this.usedDuplicates = null;
  }
  function indentString(string3, spaces) {
    const ind = common.repeat(" ", spaces);
    let position = 0;
    let result = "";
    const length = string3.length;
    while (position < length) {
      let line;
      const next = string3.indexOf("\n", position);
      if (next === -1) {
        line = string3.slice(position);
        position = length;
      } else {
        line = string3.slice(position, next + 1);
        position = next + 1;
      }
      if (line.length && line !== "\n") result += ind;
      result += line;
    }
    return result;
  }
  function generateNextLine(state, level) {
    return "\n" + common.repeat(" ", state.indent * level);
  }
  function testImplicitResolving(state, str) {
    for (let index = 0, length = state.implicitTypes.length; index < length; index += 1) if (state.implicitTypes[index].resolve(str)) return true;
    return false;
  }
  function isWhitespace(c) {
    return c === CHAR_SPACE || c === CHAR_TAB;
  }
  function isPrintable(c) {
    return c >= 32 && c <= 126 || c >= 161 && c <= 55295 && c !== 8232 && c !== 8233 || c >= 57344 && c <= 65533 && c !== CHAR_BOM || c >= 65536 && c <= 1114111;
  }
  function isNsCharOrWhitespace(c) {
    return isPrintable(c) && c !== CHAR_BOM && c !== CHAR_CARRIAGE_RETURN && c !== CHAR_LINE_FEED;
  }
  function isPlainSafe(c, prev, inblock) {
    const cIsNsCharOrWhitespace = isNsCharOrWhitespace(c);
    const cIsNsChar = cIsNsCharOrWhitespace && !isWhitespace(c);
    return (inblock ? cIsNsCharOrWhitespace : cIsNsCharOrWhitespace && c !== CHAR_COMMA && c !== CHAR_LEFT_SQUARE_BRACKET && c !== CHAR_RIGHT_SQUARE_BRACKET && c !== CHAR_LEFT_CURLY_BRACKET && c !== CHAR_RIGHT_CURLY_BRACKET) && c !== CHAR_SHARP && !(prev === CHAR_COLON && !cIsNsChar) || isNsCharOrWhitespace(prev) && !isWhitespace(prev) && c === CHAR_SHARP || prev === CHAR_COLON && cIsNsChar;
  }
  function isPlainSafeFirst(c) {
    return isPrintable(c) && c !== CHAR_BOM && !isWhitespace(c) && c !== CHAR_MINUS && c !== CHAR_QUESTION && c !== CHAR_COLON && c !== CHAR_COMMA && c !== CHAR_LEFT_SQUARE_BRACKET && c !== CHAR_RIGHT_SQUARE_BRACKET && c !== CHAR_LEFT_CURLY_BRACKET && c !== CHAR_RIGHT_CURLY_BRACKET && c !== CHAR_SHARP && c !== CHAR_AMPERSAND && c !== CHAR_ASTERISK && c !== CHAR_EXCLAMATION && c !== CHAR_VERTICAL_LINE && c !== CHAR_EQUALS && c !== CHAR_GREATER_THAN && c !== CHAR_SINGLE_QUOTE && c !== CHAR_DOUBLE_QUOTE && c !== CHAR_PERCENT && c !== CHAR_COMMERCIAL_AT && c !== CHAR_GRAVE_ACCENT;
  }
  function isPlainSafeLast(c) {
    return !isWhitespace(c) && c !== CHAR_COLON;
  }
  function codePointAt(string3, pos) {
    const first = string3.charCodeAt(pos);
    let second;
    if (first >= 55296 && first <= 56319 && pos + 1 < string3.length) {
      second = string3.charCodeAt(pos + 1);
      if (second >= 56320 && second <= 57343) return (first - 55296) * 1024 + second - 56320 + 65536;
    }
    return first;
  }
  function needIndentIndicator(string3) {
    return /^\n* /.test(string3);
  }
  var STYLE_PLAIN = 1;
  var STYLE_SINGLE = 2;
  var STYLE_LITERAL = 3;
  var STYLE_FOLDED = 4;
  var STYLE_DOUBLE = 5;
  function chooseScalarStyle(string3, singleLineOnly, indentPerLevel, lineWidth, testAmbiguousType, quotingType, forceQuotes, inblock) {
    let i;
    let char = 0;
    let prevChar = null;
    let hasLineBreak = false;
    let hasFoldableLine = false;
    const shouldTrackWidth = lineWidth !== -1;
    let previousLineBreak = -1;
    let plain = isPlainSafeFirst(codePointAt(string3, 0)) && isPlainSafeLast(codePointAt(string3, string3.length - 1));
    if (singleLineOnly || forceQuotes) for (i = 0; i < string3.length; char >= 65536 ? i += 2 : i++) {
      char = codePointAt(string3, i);
      if (!isPrintable(char)) return STYLE_DOUBLE;
      plain = plain && isPlainSafe(char, prevChar, inblock);
      prevChar = char;
    }
    else {
      for (i = 0; i < string3.length; char >= 65536 ? i += 2 : i++) {
        char = codePointAt(string3, i);
        if (char === CHAR_LINE_FEED) {
          hasLineBreak = true;
          if (shouldTrackWidth) {
            hasFoldableLine = hasFoldableLine || i - previousLineBreak - 1 > lineWidth && string3[previousLineBreak + 1] !== " ";
            previousLineBreak = i;
          }
        } else if (!isPrintable(char)) return STYLE_DOUBLE;
        plain = plain && isPlainSafe(char, prevChar, inblock);
        prevChar = char;
      }
      hasFoldableLine = hasFoldableLine || shouldTrackWidth && i - previousLineBreak - 1 > lineWidth && string3[previousLineBreak + 1] !== " ";
    }
    if (!hasLineBreak && !hasFoldableLine) {
      if (plain && !forceQuotes && !testAmbiguousType(string3)) return STYLE_PLAIN;
      return quotingType === QUOTING_TYPE_DOUBLE ? STYLE_DOUBLE : STYLE_SINGLE;
    }
    if (indentPerLevel > 9 && needIndentIndicator(string3)) return STYLE_DOUBLE;
    if (!forceQuotes) return hasFoldableLine ? STYLE_FOLDED : STYLE_LITERAL;
    return quotingType === QUOTING_TYPE_DOUBLE ? STYLE_DOUBLE : STYLE_SINGLE;
  }
  function writeScalar(state, string3, level, iskey, inblock) {
    state.dump = (function() {
      if (string3.length === 0) return state.quotingType === QUOTING_TYPE_DOUBLE ? '""' : "''";
      if (!state.noCompatMode) {
        if (DEPRECATED_BOOLEANS_SYNTAX.indexOf(string3) !== -1 || DEPRECATED_BASE60_SYNTAX.test(string3)) return state.quotingType === QUOTING_TYPE_DOUBLE ? '"' + string3 + '"' : "'" + string3 + "'";
      }
      const indent = state.indent * Math.max(1, level);
      const lineWidth = state.lineWidth === -1 ? -1 : Math.max(Math.min(state.lineWidth, 40), state.lineWidth - indent);
      const singleLineOnly = iskey || state.flowLevel > -1 && level >= state.flowLevel;
      function testAmbiguity(string4) {
        return testImplicitResolving(state, string4);
      }
      switch (chooseScalarStyle(string3, singleLineOnly, state.indent, lineWidth, testAmbiguity, state.quotingType, state.forceQuotes && !iskey, inblock)) {
        case STYLE_PLAIN:
          return string3;
        case STYLE_SINGLE:
          return "'" + string3.replace(/'/g, "''") + "'";
        case STYLE_LITERAL:
          return "|" + blockHeader(string3, state.indent) + dropEndingNewline(indentString(string3, indent));
        case STYLE_FOLDED:
          return ">" + blockHeader(string3, state.indent) + dropEndingNewline(indentString(foldString(string3, lineWidth), indent));
        case STYLE_DOUBLE:
          return '"' + escapeString(string3, lineWidth) + '"';
        default:
          throw new YAMLException2("impossible error: invalid scalar style");
      }
    })();
  }
  function blockHeader(string3, indentPerLevel) {
    const indentIndicator = needIndentIndicator(string3) ? String(indentPerLevel) : "";
    const clip = string3[string3.length - 1] === "\n";
    return indentIndicator + (clip && (string3[string3.length - 2] === "\n" || string3 === "\n") ? "+" : clip ? "" : "-") + "\n";
  }
  function dropEndingNewline(string3) {
    return string3[string3.length - 1] === "\n" ? string3.slice(0, -1) : string3;
  }
  function foldString(string3, width) {
    const lineRe = /(\n+)([^\n]*)/g;
    let result = (function() {
      let nextLF = string3.indexOf("\n");
      nextLF = nextLF !== -1 ? nextLF : string3.length;
      lineRe.lastIndex = nextLF;
      return foldLine(string3.slice(0, nextLF), width);
    })();
    let prevMoreIndented = string3[0] === "\n" || string3[0] === " ";
    let moreIndented;
    let match;
    while (match = lineRe.exec(string3)) {
      const prefix = match[1];
      const line = match[2];
      moreIndented = line[0] === " ";
      result += prefix + (!prevMoreIndented && !moreIndented && line !== "" ? "\n" : "") + foldLine(line, width);
      prevMoreIndented = moreIndented;
    }
    return result;
  }
  function foldLine(line, width) {
    if (line === "" || line[0] === " ") return line;
    const breakRe = / [^ ]/g;
    let match;
    let start = 0;
    let end;
    let curr = 0;
    let next = 0;
    let result = "";
    while (match = breakRe.exec(line)) {
      next = match.index;
      if (next - start > width) {
        end = curr > start ? curr : next;
        result += "\n" + line.slice(start, end);
        start = end + 1;
      }
      curr = next;
    }
    result += "\n";
    if (line.length - start > width && curr > start) result += line.slice(start, curr) + "\n" + line.slice(curr + 1);
    else result += line.slice(start);
    return result.slice(1);
  }
  function escapeString(string3) {
    let result = "";
    let char = 0;
    for (let i = 0; i < string3.length; char >= 65536 ? i += 2 : i++) {
      char = codePointAt(string3, i);
      const escapeSeq = ESCAPE_SEQUENCES[char];
      if (!escapeSeq && isPrintable(char)) {
        result += string3[i];
        if (char >= 65536) result += string3[i + 1];
      } else result += escapeSeq || encodeHex(char);
    }
    return result;
  }
  function writeFlowSequence(state, level, object3) {
    let _result = "";
    const _tag = state.tag;
    for (let index = 0, length = object3.length; index < length; index += 1) {
      let value = object3[index];
      if (state.replacer) value = state.replacer.call(object3, String(index), value);
      if (writeNode(state, level, value, false, false) || typeof value === "undefined" && writeNode(state, level, null, false, false)) {
        if (_result !== "") _result += "," + (!state.condenseFlow ? " " : "");
        _result += state.dump;
      }
    }
    state.tag = _tag;
    state.dump = "[" + _result + "]";
  }
  function writeBlockSequence(state, level, object3, compact) {
    let _result = "";
    const _tag = state.tag;
    for (let index = 0, length = object3.length; index < length; index += 1) {
      let value = object3[index];
      if (state.replacer) value = state.replacer.call(object3, String(index), value);
      if (writeNode(state, level + 1, value, true, true, false, true) || typeof value === "undefined" && writeNode(state, level + 1, null, true, true, false, true)) {
        if (!compact || _result !== "") _result += generateNextLine(state, level);
        if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) _result += "-";
        else _result += "- ";
        _result += state.dump;
      }
    }
    state.tag = _tag;
    state.dump = _result || "[]";
  }
  function writeFlowMapping(state, level, object3) {
    let _result = "";
    const _tag = state.tag;
    const objectKeyList = Object.keys(object3);
    for (let index = 0, length = objectKeyList.length; index < length; index += 1) {
      let pairBuffer = "";
      if (_result !== "") pairBuffer += ", ";
      if (state.condenseFlow) pairBuffer += '"';
      const objectKey = objectKeyList[index];
      let objectValue = object3[objectKey];
      if (state.replacer) objectValue = state.replacer.call(object3, objectKey, objectValue);
      if (!writeNode(state, level, objectKey, false, false)) continue;
      if (state.dump.length > 1024) pairBuffer += "? ";
      pairBuffer += state.dump + (state.condenseFlow ? '"' : "") + ":" + (state.condenseFlow ? "" : " ");
      if (!writeNode(state, level, objectValue, false, false)) continue;
      pairBuffer += state.dump;
      _result += pairBuffer;
    }
    state.tag = _tag;
    state.dump = "{" + _result + "}";
  }
  function writeBlockMapping(state, level, object3, compact) {
    let _result = "";
    const _tag = state.tag;
    const objectKeyList = Object.keys(object3);
    if (state.sortKeys === true) objectKeyList.sort();
    else if (typeof state.sortKeys === "function") objectKeyList.sort(state.sortKeys);
    else if (state.sortKeys) throw new YAMLException2("sortKeys must be a boolean or a function");
    for (let index = 0, length = objectKeyList.length; index < length; index += 1) {
      let pairBuffer = "";
      if (!compact || _result !== "") pairBuffer += generateNextLine(state, level);
      const objectKey = objectKeyList[index];
      let objectValue = object3[objectKey];
      if (state.replacer) objectValue = state.replacer.call(object3, objectKey, objectValue);
      if (!writeNode(state, level + 1, objectKey, true, true, true)) continue;
      const explicitPair = state.tag !== null && state.tag !== "?" || state.dump && state.dump.length > 1024;
      if (explicitPair) if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) pairBuffer += "?";
      else pairBuffer += "? ";
      pairBuffer += state.dump;
      if (explicitPair) pairBuffer += generateNextLine(state, level);
      if (!writeNode(state, level + 1, objectValue, true, explicitPair)) continue;
      if (state.dump && CHAR_LINE_FEED === state.dump.charCodeAt(0)) pairBuffer += ":";
      else pairBuffer += ": ";
      pairBuffer += state.dump;
      _result += pairBuffer;
    }
    state.tag = _tag;
    state.dump = _result || "{}";
  }
  function detectType(state, object3, explicit) {
    const typeList = explicit ? state.explicitTypes : state.implicitTypes;
    for (let index = 0, length = typeList.length; index < length; index += 1) {
      const type = typeList[index];
      if ((type.instanceOf || type.predicate) && (!type.instanceOf || typeof object3 === "object" && object3 instanceof type.instanceOf) && (!type.predicate || type.predicate(object3))) {
        if (explicit) if (type.multi && type.representName) state.tag = type.representName(object3);
        else state.tag = type.tag;
        else state.tag = "?";
        if (type.represent) {
          const style = state.styleMap[type.tag] || type.defaultStyle;
          let _result;
          if (_toString.call(type.represent) === "[object Function]") _result = type.represent(object3, style);
          else if (_hasOwnProperty.call(type.represent, style)) _result = type.represent[style](object3, style);
          else throw new YAMLException2("!<" + type.tag + '> tag resolver accepts not "' + style + '" style');
          state.dump = _result;
        }
        return true;
      }
    }
    return false;
  }
  function writeNode(state, level, object3, block, compact, iskey, isblockseq) {
    state.tag = null;
    state.dump = object3;
    if (!detectType(state, object3, false)) detectType(state, object3, true);
    const type = _toString.call(state.dump);
    const inblock = block;
    if (block) block = state.flowLevel < 0 || state.flowLevel > level;
    const objectOrArray = type === "[object Object]" || type === "[object Array]";
    let duplicateIndex;
    let duplicate;
    if (objectOrArray) {
      duplicateIndex = state.duplicates.indexOf(object3);
      duplicate = duplicateIndex !== -1;
    }
    if (state.tag !== null && state.tag !== "?" || duplicate || state.indent !== 2 && level > 0) compact = false;
    if (duplicate && state.usedDuplicates[duplicateIndex]) state.dump = "*ref_" + duplicateIndex;
    else {
      if (objectOrArray && duplicate && !state.usedDuplicates[duplicateIndex]) state.usedDuplicates[duplicateIndex] = true;
      if (type === "[object Object]") if (block && Object.keys(state.dump).length !== 0) {
        writeBlockMapping(state, level, state.dump, compact);
        if (duplicate) state.dump = "&ref_" + duplicateIndex + state.dump;
      } else {
        writeFlowMapping(state, level, state.dump);
        if (duplicate) state.dump = "&ref_" + duplicateIndex + " " + state.dump;
      }
      else if (type === "[object Array]") if (block && state.dump.length !== 0) {
        if (state.noArrayIndent && !isblockseq && level > 0) writeBlockSequence(state, level - 1, state.dump, compact);
        else writeBlockSequence(state, level, state.dump, compact);
        if (duplicate) state.dump = "&ref_" + duplicateIndex + state.dump;
      } else {
        writeFlowSequence(state, level, state.dump);
        if (duplicate) state.dump = "&ref_" + duplicateIndex + " " + state.dump;
      }
      else if (type === "[object String]") {
        if (state.tag !== "?") writeScalar(state, state.dump, level, iskey, inblock);
      } else if (type === "[object Undefined]") return false;
      else {
        if (state.skipInvalid) return false;
        throw new YAMLException2("unacceptable kind of an object to dump " + type);
      }
      if (state.tag !== null && state.tag !== "?") {
        let tagStr = encodeURI(state.tag[0] === "!" ? state.tag.slice(1) : state.tag).replace(/!/g, "%21");
        if (state.tag[0] === "!") tagStr = "!" + tagStr;
        else if (tagStr.slice(0, 18) === "tag:yaml.org,2002:") tagStr = "!!" + tagStr.slice(18);
        else tagStr = "!<" + tagStr + ">";
        state.dump = tagStr + " " + state.dump;
      }
    }
    return true;
  }
  function getDuplicateReferences(object3, state) {
    const objects = [];
    const duplicatesIndexes = [];
    inspectNode(object3, objects, duplicatesIndexes);
    const length = duplicatesIndexes.length;
    for (let index = 0; index < length; index += 1) state.duplicates.push(objects[duplicatesIndexes[index]]);
    state.usedDuplicates = new Array(length);
  }
  function inspectNode(object3, objects, duplicatesIndexes) {
    if (object3 !== null && typeof object3 === "object") {
      const index = objects.indexOf(object3);
      if (index !== -1) {
        if (duplicatesIndexes.indexOf(index) === -1) duplicatesIndexes.push(index);
      } else {
        objects.push(object3);
        if (Array.isArray(object3)) for (let i = 0, length = object3.length; i < length; i += 1) inspectNode(object3[i], objects, duplicatesIndexes);
        else {
          const objectKeyList = Object.keys(object3);
          for (let i = 0, length = objectKeyList.length; i < length; i += 1) inspectNode(object3[objectKeyList[i]], objects, duplicatesIndexes);
        }
      }
    }
  }
  function dump2(input, options) {
    options = options || {};
    const state = new State(options);
    if (!state.noRefs) getDuplicateReferences(input, state);
    let value = input;
    if (state.replacer) value = state.replacer.call({ "": value }, "", value);
    if (writeNode(state, 0, value, true, true)) return state.dump + "\n";
    return "";
  }
  module.exports.dump = dump2;
}));
var import_js_yaml = /* @__PURE__ */ __toESM2((/* @__PURE__ */ __commonJSMin(((exports, module) => {
  var loader = require_loader();
  var dumper = require_dumper();
  function renamed(from, to) {
    return function() {
      throw new Error("Function yaml." + from + " is removed in js-yaml 4. Use yaml." + to + " instead, which is now safe by default.");
    };
  }
  module.exports.Type = require_type();
  module.exports.Schema = require_schema();
  module.exports.FAILSAFE_SCHEMA = require_failsafe();
  module.exports.JSON_SCHEMA = require_json();
  module.exports.CORE_SCHEMA = require_core3();
  module.exports.DEFAULT_SCHEMA = require_default();
  module.exports.load = loader.load;
  module.exports.loadAll = loader.loadAll;
  module.exports.dump = dumper.dump;
  module.exports.YAMLException = require_exception();
  module.exports.types = {
    binary: require_binary(),
    float: require_float(),
    map: require_map(),
    null: require_null(),
    pairs: require_pairs(),
    set: require_set(),
    timestamp: require_timestamp(),
    bool: require_bool(),
    int: require_int(),
    merge: require_merge(),
    omap: require_omap(),
    seq: require_seq(),
    str: require_str()
  };
  module.exports.safeLoad = renamed("safeLoad", "load");
  module.exports.safeLoadAll = renamed("safeLoadAll", "loadAll");
  module.exports.safeDump = renamed("safeDump", "dump");
})))(), 1);
var { Type, Schema, FAILSAFE_SCHEMA, JSON_SCHEMA, CORE_SCHEMA, DEFAULT_SCHEMA, load, loadAll, dump, YAMLException, types, safeLoad, safeLoadAll, safeDump } = import_js_yaml.default;
var index_vite_proxy_tmp_default = import_js_yaml.default;

// engine/serializers/yaml.mjs
function invalid(message) {
  throw new NogginError(message, { code: "invalid-document", exitCode: 2 });
}
function unsupported(message) {
  throw new NogginError(message, { code: "unsupported-schema", exitCode: 2 });
}
function fromYaml(text) {
  if (typeof text !== "string") invalid("fromYaml: expected a string");
  if (!text.trim()) {
    return { schemaVersion: SCHEMA_VERSION, items: [] };
  }
  let data;
  try {
    data = index_vite_proxy_tmp_default.load(text);
  } catch (e) {
    invalid(`failed to parse YAML: ${e.message}`);
  }
  return normalizeParsed(data);
}
function toYaml(doc) {
  return index_vite_proxy_tmp_default.dump(withInstructionsFirst(doc), { noRefs: true, lineWidth: 100, sortKeys: false });
}
function withInstructionsFirst(doc) {
  if (!doc || doc.title === void 0 && doc.instructions === void 0 && doc.skills === void 0 && doc.collaborators === void 0 && doc.deleted === void 0) return doc;
  const { schemaVersion, title, instructions, skills, collaborators, items, deleted, ...rest } = doc;
  return {
    schemaVersion,
    ...title !== void 0 ? { title } : {},
    ...instructions !== void 0 ? { instructions } : {},
    ...skills !== void 0 && skills.length > 0 ? { skills } : {},
    ...collaborators !== void 0 ? { collaborators } : {},
    items,
    ...rest,
    ...deleted !== void 0 && deleted.length > 0 ? { deleted } : {}
  };
}
function normalizeParsed(data) {
  if (!data || typeof data !== "object") invalid("expected a mapping at the top level");
  if (data.schemaVersion !== SCHEMA_VERSION) {
    unsupported(
      `schemaVersion ${data.schemaVersion} not supported by this build (expected ${SCHEMA_VERSION}).`
    );
  }
  if (!Array.isArray(data.items)) invalid("expected items array");
  delete data.active;
  for (const f of data.items) {
    if (f && typeof f.linkTo === "string") continue;
    normalizeItemHistory(f, (msg) => invalid(msg));
    if ("closedAt" in f) delete f.closedAt;
    if ("pushedAt" in f) delete f.pushedAt;
  }
  if (data.deleted !== void 0) {
    if (!Array.isArray(data.deleted)) invalid("expected deleted array");
    for (const f of data.deleted) {
      if (!f || typeof f !== "object") invalid("deleted entry must be an object");
      normalizeItemHistory(f, (msg) => invalid(msg));
    }
  }
  data.schemaVersion = SCHEMA_VERSION;
  return data;
}

// engine/providers/file.mjs
init_safe_file();
var DEFAULT_POLL_INTERVAL_MS = 2e3;
var WINDOWS_WATCH_POLL_INTERVAL_MS = 250;
var fileProvider = {
  scheme: "file",
  async open(location, opts) {
    const original = opts && typeof opts.location === "string" && opts.location || String(location || "");
    const filePath = resolveFilePath(location, original);
    if (!filePath) throw new NogginError("location required", { code: "no-location", exitCode: 2 });
    const noggin = new FileNoggin(path2.resolve(filePath), { ...opts, _originalLocation: original });
    await noggin._init();
    return noggin;
  }
};
providers.register(fileProvider);
async function openFileNoggin(filePath, opts) {
  return fileProvider.open(filePath, opts);
}
var FileNoggin = class {
  constructor(filePath, opts = {}) {
    this.file = filePath;
    this.location = url.pathToFileURL(filePath).href;
    this.sourceUri = this.location;
    this._describe = typeof opts._originalLocation === "string" && opts._originalLocation || filePath;
    this.readOnly = false;
    this._doc = { schemaVersion: SCHEMA_VERSION, items: [] };
    this._changeListeners = /* @__PURE__ */ new Set();
    this._errorListeners = /* @__PURE__ */ new Set();
    this._watcher = null;
    this._reloadTimer = null;
    this._pollTimer = null;
    this._lastStamp = null;
    this._lastErrorKey = null;
    this._reader = null;
    this._disposed = false;
    this._queue = createQueue();
    this._watchOnInit = opts.watch === true;
    this._saveTimeoutMs = opts.lockTimeout || SAVE_TIMEOUT_MS;
    this._settleMs = opts.emptyFileWaitMs;
    const isWindows = process.platform === "win32";
    this._pollIntervalMs = typeof opts.pollIntervalMs === "number" ? opts.pollIntervalMs : isWindows && this._watchOnInit ? WINDOWS_WATCH_POLL_INTERVAL_MS : DEFAULT_POLL_INTERVAL_MS;
    if (isWindows && this._pollIntervalMs > 0) this._watchOnInit = false;
    this.onDidChange = (handler) => {
      this._changeListeners.add(handler);
      return { dispose: () => this._changeListeners.delete(handler) };
    };
    this.onDidError = (handler) => {
      this._errorListeners.add(handler);
      return { dispose: () => this._errorListeners.delete(handler) };
    };
    bindNogginVerbs(this);
  }
  async _init() {
    try {
      const { bytes, stamp } = await readFileSafely(this.file, { settleMs: this._settleMs, timeoutMs: this._saveTimeoutMs });
      this._doc = parseDocument(bytes);
      this._lastStamp = stamp;
    } catch (e) {
      throw fileProblem(e, this.file);
    }
    if (this._watchOnInit) this._startWatch();
    if (this._pollIntervalMs > 0) this._startPoll();
    return this;
  }
  // ── Read accessors ──────────────────────────────────────────────────
  get items() {
    return this._doc.items;
  }
  get roots() {
    return childrenOfImpl(this._doc.items, null);
  }
  get title() {
    return this._doc.title ?? "";
  }
  get instructions() {
    return this._doc.instructions ?? "";
  }
  get skills() {
    return this._doc.skills ?? [];
  }
  get collaborators() {
    return this._doc.collaborators ?? [];
  }
  get deleted() {
    return this._doc.deleted ?? [];
  }
  findByKey(key) {
    return findByKey2(this._doc.items, key);
  }
  childrenOf(parentKey) {
    return childrenOfImpl(this._doc.items, parentKey || null);
  }
  pathOf(item) {
    return pathOf({ items: this._doc.items }, item);
  }
  resolvePath(p) {
    return resolvePath({ items: this._doc.items }, p);
  }
  tryResolvePath(p) {
    return tryResolvePath({ items: this._doc.items }, p);
  }
  describe() {
    return this._describe;
  }
  // ── The single mutator ──────────────────────────────────────────────
  transact(plan, { signal } = {}) {
    if (typeof plan !== "function") {
      return Promise.reject(new NogginError("transact requires a plan function", { code: "invalid-op", exitCode: 2 }));
    }
    const deadline = performance.now() + this._saveTimeoutMs;
    return this._queue.run(async () => {
      const prevHandleDoc = this._doc;
      const change = (bytes) => {
        let before;
        try {
          before = parseDocument(bytes);
        } catch (e) {
          throw fileProblem(e, this.file, { saving: true });
        }
        const done2 = runTransactionPlan(before, plan);
        return { next: done2.after === before ? null : toYaml(done2.after), value: done2 };
      };
      let saved;
      try {
        saved = await saveFile(this.file, change, {
          deadline,
          signal,
          hadContents: hasContents(prevHandleDoc),
          settleMs: this._settleMs
        });
      } catch (e) {
        throw e instanceof SafeFileError ? fileProblem(e, this.file, { saving: true }) : e;
      }
      const done = saved.value;
      this._lastStamp = saved.stamp;
      this._reader = null;
      this._show(done.after);
      return done;
    }, signal);
  }
  // ── Lifecycle ───────────────────────────────────────────────────────
  async dispose() {
    if (this._disposed) return;
    this._disposed = true;
    if (this._reloadTimer) {
      clearTimeout(this._reloadTimer);
      this._reloadTimer = null;
    }
    if (this._pollTimer) {
      clearInterval(this._pollTimer);
      this._pollTimer = null;
    }
    if (this._watcher) {
      try {
        this._watcher.close();
      } catch {
      }
      this._watcher = null;
    }
    this._changeListeners.clear();
    this._errorListeners.clear();
    await this._queue.idle();
  }
  // ── Internals ───────────────────────────────────────────────────────
  _fireChange(event) {
    for (const h of this._changeListeners) {
      try {
        h(event);
      } catch {
      }
    }
  }
  _fireError(err) {
    for (const h of this._errorListeners) {
      try {
        h(err);
      } catch {
      }
    }
  }
  _startWatch() {
    const dir = path2.dirname(this.file);
    if (!fs2.existsSync(dir)) return;
    try {
      this._watcher = fs2.watch(dir, { persistent: false }, (_event, name) => {
        if (!name) {
          this._scheduleReload();
          return;
        }
        if (path2.basename(this.file) === name) this._scheduleReload();
      });
      this._watcher.on("error", () => {
        try {
          this._watcher?.close();
        } catch {
        }
        this._watcher = null;
      });
    } catch {
    }
  }
  /**
   * Same-tab / same-process drift poll. Runs a cheap `fs.statSync`
   * on the tracked file; if it's a different version from the last
   * known one, schedules a full reload. The reload path is idempotent
   * with the watcher — both funnel through `_maybeReload`, which is
   * serialised via the mutation queue.
   *
   * Runs unconditionally (unless disabled with `pollIntervalMs: 0`)
   * because it's the safety net for filesystems where `fs.watch`
   * silently drops events.
   */
  _startPoll() {
    if (typeof setInterval !== "function") return;
    this._pollTimer = setInterval(() => {
      if (this._disposed) return;
      if (stampOrProblem(this.file) === this._lastStamp) return;
      this._scheduleReload();
    }, this._pollIntervalMs);
    if (this._pollTimer && typeof this._pollTimer.unref === "function") {
      this._pollTimer.unref();
    }
  }
  _scheduleReload() {
    if (this._reloadTimer) return;
    this._reloadTimer = setTimeout(() => {
      this._reloadTimer = null;
      if (this._disposed) return;
      void this._maybeReload();
    }, 50);
    if (this._reloadTimer && typeof this._reloadTimer.unref === "function") {
      this._reloadTimer.unref();
    }
  }
  _maybeReload() {
    return this._queue.run(() => {
      if (this._disposed) return;
      this._reader ??= createReader(this.file, { hadContents: hasContents(this._doc), settleMs: this._settleMs });
      const stamp = stampOrProblem(this.file);
      let next;
      try {
        const found = this._reader.attempt();
        if (!found) {
          this._scheduleReload();
          return;
        }
        this._reader = null;
        this._lastStamp = found.stamp;
        next = parseDocument(found.bytes);
      } catch (e) {
        this._reader = null;
        if (e.reason !== "denied") this._lastStamp = stamp;
        const problem = fileProblem(e, this.file);
        const errorKey = `${stamp}:${problem.code}:${problem.message}`;
        if (errorKey !== this._lastErrorKey) {
          this._lastErrorKey = errorKey;
          this._fireError(problem);
        }
        return;
      }
      this._show(next);
    });
  }
  /** Take on contents that were read without a problem. */
  _show(next) {
    const problemOver = this._lastErrorKey !== null;
    const changes = diffDocuments(this._doc, next);
    this._lastErrorKey = null;
    this._doc = next;
    if (changes.length > 0 || problemOver) this._fireChange(changes);
  }
};
function parseDocument(bytes) {
  return freezeDocument(bytes === null ? { schemaVersion: SCHEMA_VERSION, items: [] } : normalizeDocument(fromYaml(bytes.toString("utf8"))));
}
function hasContents(doc) {
  return Boolean(doc.items?.length || doc.title || doc.instructions || doc.skills?.length || doc.collaborators?.length || doc.deleted?.length);
}
var WHAT_TO_DO = {
  empty: " Delete it to start a new noggin.",
  gone: " Open it again to start a new noggin."
};
function fileProblem(error2, file, { saving = false } = {}) {
  const { code = "io", exitCode = 2, data } = error2 instanceof NogginError ? error2 : error2.reason === "held" ? { code: "lock-timeout", exitCode: 1 } : error2.reason === "gone" ? { code: "no-file" } : {};
  const what = error2 instanceof NogginError ? `The file isn't a noggin this version can read: ${error2.message}` : error2.message;
  const message = `${saving ? "NOT saved. " : ""}${what}${WHAT_TO_DO[error2.reason] ?? ""}`;
  return new NogginError(message, { code, exitCode, data: { ...data, path: file } });
}
function stampOrProblem(file) {
  try {
    return fileStamp(file);
  } catch (error2) {
    return String(error2.code);
  }
}
function expandHome(p) {
  if (!p) return p;
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) return path2.join(os.homedir(), p.slice(2));
  return p;
}
function resolveFilePath(location, original) {
  const orig = String(original || "");
  if (orig.startsWith("file://")) {
    try {
      return url.fileURLToPath(orig);
    } catch {
    }
  }
  return expandHome(String(location || ""));
}
function findByKey2(items, key) {
  if (!key) return null;
  return items.find((f) => f.key === key) || null;
}
function childrenOfImpl(items, parentKey) {
  return items.filter((f) => (f.parentKey ?? null) === (parentKey ?? null));
}

// mcp/error-messages.mjs
function mcpErrorMessage(ctx) {
  return ctx.message;
}

// mcp/tools.mjs
var _noggins = /* @__PURE__ */ new Map();
async function openNogginByLocation(location, opts = {}) {
  let p = _noggins.get(location);
  if (!p) {
    p = /^[a-z][a-z0-9+.-]*:\/\//i.test(location) ? openNoggin(location, opts) : openFileNoggin(location, { ...opts, location });
    _noggins.set(location, p);
    p.catch(() => _noggins.delete(location));
  }
  return p;
}
async function disposeCachedNoggins() {
  const pending = [..._noggins.values()];
  _noggins.clear();
  await Promise.all(pending.map(async (p) => {
    try {
      const noggin = await p;
      await noggin.dispose();
    } catch {
    }
  }));
}
function placementFrom(input, { required: required2 }) {
  const kinds = ["before", "after", "into"];
  const present = kinds.filter((k) => input?.[k]);
  if (present.length === 0) {
    if (required2) throw new Error("exactly one of before/after/into is required");
    return void 0;
  }
  if (present.length > 1) throw new Error("choose at most one of before/after/into");
  const kind = present[0];
  return { kind, anchor: String(input[kind]) };
}
var NOGGIN_PROP = {
  type: "string",
  description: "canonical location of the noggin to operate on \u2014 e.g. `~/.noggin.yaml`, `./.noggin.yaml`, `/abs/path.yaml`, or `file:///abs/path.yaml`. Required on every tool call."
};
var KEY_PROP = { type: "string", description: "the item key (the stable identifier in brackets at the end of a row in noggin_show; keys never shift, outline paths like 1.2 are rejected)" };
var TITLE_PROP = { type: "string", description: "item title (one line)" };
var PLACEMENT_PROPS = {
  before: { type: "string", description: "place as sibling before this anchor key" },
  after: { type: "string", description: "place as sibling after this anchor key" },
  into: { type: "string", description: "place as last child of this anchor key" }
};
var CLOSE_FLAGS = {
  force: { type: "boolean", description: "close even if open descendants or open prerequisites exist (leaves them open)" },
  closeAll: { type: "boolean", description: "cascade-close all open descendants first (never closes prerequisites)" }
};
function schemaWithNoggin({ properties = {}, required: required2 = [] } = {}) {
  return {
    type: "object",
    required: ["noggin", ...required2],
    properties: { noggin: NOGGIN_PROP, ...properties },
    additionalProperties: false
  };
}
function attributionOf(by, byName) {
  return { by, ...byName ? { byName } : {} };
}
function rejectUnknownArguments(tool) {
  const known = Object.keys(tool.inputSchema.properties ?? {});
  const { handler } = tool;
  return {
    ...tool,
    handler: (input, noggin, by, settings, byName, ctx, byMeta) => {
      const unknown2 = Object.keys(input ?? {}).filter((k) => !known.includes(k));
      if (unknown2.length > 0) {
        const names = unknown2.map((k) => `\`${k}\``).join(", ");
        throw new Error(`unknown argument${unknown2.length > 1 ? "s" : ""} ${names} for ${tool.name}; valid arguments: ${known.join(", ") || "(none)"}`);
      }
      return handler(input, noggin, by, settings, byName, ctx, byMeta);
    }
  };
}
var USER_INSTRUCTIONS_SETTING = "agent.instructions";
var USER_SKILLS_SETTING = "agent.skills";
async function skillHandler(input, noggin, _by, settings, _byName, ctx) {
  if (input.delete !== void 0 && typeof input.delete !== "boolean") {
    throw new Error("delete must be a boolean");
  }
  const isDelete = input.delete === true;
  const isSave = input.body !== void 0 || input.description !== void 0 || input.scope !== void 0 || input.appliesTo !== void 0 || input.renameFrom !== void 0;
  if (isDelete && isSave) {
    throw new Error("delete cannot be combined with body, description, scope, appliesTo, or renameFrom");
  }
  if (!isDelete && !isSave && input.layer !== void 0) {
    throw new Error("layer is only used when saving or deleting a skill");
  }
  if (isSave || isDelete) {
    if (input.layer === "builtin") {
      throw new Error("built-in skills are read-only");
    }
    if (input.layer !== "noggin" && input.layer !== "user") {
      throw new Error(`layer is required when ${isDelete ? "deleting" : "saving"} a skill: "noggin" or "user"`);
    }
    const rawName2 = typeof input.name === "string" ? input.name.trim() : "";
    if (!rawName2) {
      throw new Error(`name is required when ${isDelete ? "deleting" : "saving"} a skill`);
    }
    if (isDelete) {
      if (input.layer === "noggin") {
        const res = await verbs.deleteSkill(noggin, { name: rawName2 }, ctx);
        return { deleted: res.deleted, layer: "noggin" };
      }
      if (!settings) throw new Error("user skills aren't available in this host");
      const current2 = cloneSkills(settings.get(USER_SKILLS_SETTING));
      const idx = current2.findIndex((s) => s.name.toLowerCase() === rawName2.toLowerCase());
      if (idx === -1) throw new Error(`no user skill named '${rawName2}'`);
      const [removed] = current2.splice(idx, 1);
      await settings.set(USER_SKILLS_SETTING, current2);
      return { deleted: removed.name, layer: "user" };
    }
    const normalized = normalizeSkill(
      { name: rawName2, description: input.description, scope: input.scope, appliesTo: input.appliesTo, body: input.body },
      { defaultScope: "noggin" }
    );
    let renameFrom;
    if (input.renameFrom !== void 0) {
      if (typeof input.renameFrom !== "string" || !input.renameFrom.trim()) {
        throw new Error("renameFrom must be a non-empty string when provided");
      }
      renameFrom = input.renameFrom.trim();
    }
    const hidesBuiltin = isBuiltinSkillName(normalized.name);
    if (input.layer === "noggin") {
      await verbs.setSkill(noggin, { ...normalized, ...renameFrom ? { renameFrom } : {} }, ctx);
      return { saved: normalized, layer: "noggin", hidesBuiltin };
    }
    if (!settings) throw new Error("user skills aren't available in this host");
    const current = cloneSkills(settings.get(USER_SKILLS_SETTING));
    const nextKey = normalized.name.toLowerCase();
    if (renameFrom) {
      const fromIdx = current.findIndex((s) => s.name.toLowerCase() === renameFrom.toLowerCase());
      if (fromIdx === -1) throw new Error(`no user skill named '${renameFrom}'`);
      const collisionIdx = current.findIndex((s, i) => i !== fromIdx && s.name.toLowerCase() === nextKey);
      if (collisionIdx !== -1) throw new Error(`user skill '${normalized.name}' already exists`);
      current[fromIdx] = normalized;
    } else {
      const existingIdx = current.findIndex((s) => s.name.toLowerCase() === nextKey);
      if (existingIdx !== -1) current[existingIdx] = normalized;
      else current.push(normalized);
    }
    await settings.set(USER_SKILLS_SETTING, current);
    return { saved: normalized, layer: "user", hidesBuiltin };
  }
  const userSkills = settings ? settings.get(USER_SKILLS_SETTING) : [];
  const skills = resolveSkills({
    nogginSkills: Array.isArray(noggin?.skills) ? noggin.skills : [],
    userSkills: Array.isArray(userSkills) ? userSkills : []
  });
  const rawName = input.name;
  if (rawName === void 0) return { skills };
  if (typeof rawName !== "string") throw new Error("name must be a string");
  const name = rawName.trim();
  if (!name) return { skills };
  const skill = findSkill(name, skills);
  if (!skill) {
    const available = skills.map((s) => s.name).join(", ") || "(none)";
    throw new Error(`unknown skill '${name}'; available skills: ${available}`);
  }
  return { skill };
}
async function instructionsHandler(input, noggin, _by, settings, _byName, ctx) {
  const hasReplace = input.replace !== void 0;
  const hasAppend = input.append !== void 0;
  if (hasReplace && hasAppend) throw new Error("pass at most one of replace or append");
  if (hasReplace || hasAppend) {
    const text = hasReplace ? input.replace : input.append;
    if (typeof text !== "string") throw new Error(`${hasReplace ? "replace" : "append"} must be a string`);
    if (input.layer === "noggin") {
      await verbs.setInstructions(noggin, { text, append: hasAppend }, ctx);
    } else if (input.layer === "user") {
      if (!settings) throw new Error("user instructions aren't available in this host");
      if (hasAppend && !text.trim()) throw new Error("append text is required");
      const current = settings.get(USER_INSTRUCTIONS_SETTING).replace(/\s+$/, "");
      const next = hasAppend ? current ? `${current}

${text}` : text : text.trim() ? text : "";
      await settings.set(USER_INSTRUCTIONS_SETTING, next);
    } else {
      throw new Error('layer is required with replace or append: "noggin" or "user"');
    }
  }
  return {
    noggin: noggin.instructions,
    ...settings ? { user: settings.get(USER_INSTRUCTIONS_SETTING) } : {}
  };
}
var ATTACHMENT_ITEM_SCHEMA = {
  type: "object",
  required: ["target"],
  properties: {
    target: { type: "string", description: "URL (https://..., file:///...), ~/..., or repo-relative POSIX file path" },
    label: { type: "string", description: "optional single-line display label" }
  },
  additionalProperties: false
};
var ADD_NODE_PROPERTIES = {
  title: TITLE_PROP,
  description: { type: "string", description: "Markdown description: a few plain sentences on why the item exists, what it covers, and where it came from. Give one for every item you add, children included" },
  ref: { type: "string", description: "optional local handle starting with % (e.g. %design) so other items in this add call can list it in prerequisites; discarded after keys are generated" },
  status: { type: "string", enum: ["draft", "pending", "in_progress", "done"], description: "initial status (defaults to pending)" },
  paused: { type: "boolean", description: "create the item paused (refused when status is done)" },
  notes: { type: "array", items: { type: "string" }, description: "initial prose notes to record on the item" },
  attachments: { type: "array", items: ATTACHMENT_ITEM_SCHEMA, description: "files or URLs to attach (deduplicated by target)" },
  prerequisites: { type: "array", items: { type: "string" }, description: "existing item keys or %refs from this add call that must be done first" }
};
var ADD_NODE_SCHEMA = {
  type: "object",
  required: ["title"],
  properties: {
    ...ADD_NODE_PROPERTIES,
    children: {
      type: "array",
      items: { type: "object" },
      description: "nested child items (same shape: title, description, optional ref, status, paused, notes, attachments, prerequisites, children)"
    }
  },
  additionalProperties: false
};
var KNOWN_ADD_NODE_KEYS = /* @__PURE__ */ new Set([...Object.keys(ADD_NODE_PROPERTIES), "children"]);
function normalizeMcpAddNode(raw, pathLabel = "item") {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${pathLabel} must be an object`);
  }
  const unknown2 = Object.keys(raw).filter((k) => !KNOWN_ADD_NODE_KEYS.has(k));
  if (unknown2.length > 0) {
    const names = unknown2.map((k) => `\`${k}\``).join(", ");
    throw new Error(`unknown field${unknown2.length > 1 ? "s" : ""} ${names} on ${pathLabel}; valid fields: ${[...KNOWN_ADD_NODE_KEYS].join(", ")}`);
  }
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) throw new Error(`${pathLabel}: title is required`);
  const out = { title };
  if (raw.description !== void 0) out.description = raw.description;
  if (raw.ref !== void 0) out.ref = raw.ref;
  if (raw.status !== void 0) out.status = raw.status;
  if (raw.paused !== void 0) out.paused = raw.paused;
  if (raw.notes !== void 0) out.notes = raw.notes;
  if (raw.attachments !== void 0) out.attachments = raw.attachments;
  if (raw.prerequisites !== void 0) out.prerequisites = raw.prerequisites;
  if (raw.children !== void 0) {
    if (!Array.isArray(raw.children)) throw new Error(`${pathLabel}.children must be an array`);
    out.children = raw.children.map((c, i) => normalizeMcpAddNode(c, `${pathLabel}.children[${i}]`));
  }
  return out;
}
var CHANGED_ITEM = "Returns the changed item as a one-entry text tree (see noggin_show).";
var changedItem = (data) => formatTarget(data);
var TOOLS = [
  {
    name: "noggin_show",
    description: "Show the tree as text, one row per item: `- <path> <state> <title> [<key>]`, children indented two spaces under their parent. States: \u25CC draft, \u25CB ready, \u2296 waiting on a prerequisite, \u25D1 in progress, \u29B7 paused, \u2713 done, \u2339 archived. A link row ends `[<link key> \u2192 <item key>]`. An item's prerequisites, attachments, prose notes (with withNotes), or full structured history (with withHistory) are listed under it. An empty result means the noggin has no items. Without a key: the whole tree, fully expanded. With a key: that item in context (spine + peers + first-level children). Use includeStates / excludeStates to filter by state. Look before your first change in a chat (or when a user names an outline path like 1.2), so you have the stable item keys.",
    inputSchema: schemaWithNoggin({
      properties: {
        key: KEY_PROP,
        noChildren: { type: "boolean", description: "omit first-level children of the target" },
        withSiblings: { type: "boolean", description: "also include ancestor sibling rows at every depth" },
        withDescendants: { type: "boolean", description: "expand the target subtree recursively" },
        withAll: { type: "boolean", description: "shorthand for withSiblings + withDescendants" },
        withDescriptions: { type: "boolean", description: "include item descriptions: for the target and everything under it, or for every item without a key (also included with withNotes / withHistory)" },
        withNotes: { type: "boolean", description: "include prose notes (and descriptions): for the target and everything under it, or for every item without a key" },
        withHistory: { type: "boolean", description: "include full structured history (notes + audit events + descriptions): for the target and everything under it, or for every item without a key; supersedes withNotes" },
        includeStates: {
          type: "array",
          items: { type: "string", enum: ["draft", "ready", "waiting", "in_progress", "paused", "done", "archived"] },
          description: "keep only items in these projected states (plus ancestors needed as path context)"
        },
        excludeStates: {
          type: "array",
          items: { type: "string", enum: ["draft", "ready", "waiting", "in_progress", "paused", "done", "archived"] },
          description: "omit items in these projected states (unless needed as path context for a matching descendant)"
        }
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => verbs.show(noggin, {
      key: input.key,
      includeChildren: input.noChildren === true ? false : void 0,
      withSiblings: input.withSiblings === true || input.withAll === true,
      withDescendants: input.withDescendants === true || input.withAll === true,
      withDescriptions: input.withDescriptions === true,
      withNotes: input.withNotes === true,
      withHistory: input.withHistory === true,
      ...input.includeStates !== void 0 ? { includeStates: input.includeStates } : {},
      ...input.excludeStates !== void 0 ? { excludeStates: input.excludeStates } : {},
      ...attributionOf(by, byName)
    }, ctx),
    format: (data, input) => formatTree(data, {
      descriptions: input.withDescriptions === true,
      notes: input.withNotes === true,
      history: input.withHistory === true
    })
  },
  {
    name: "noggin_add",
    description: "Add one or more items (optionally nested subtrees with rich initial fields) in a single atomic call. Give every item, children included, a `description` saying why it exists, what it covers, and where it came from; a title alone means little once this chat is gone. Pass top-level `title` and `description` (plus optional `children`, `status`, `paused`, `notes`, `attachments`, `prerequisites`, `ref`) for a single item or subtree, OR pass `items` (mutually exclusive with top-level item fields) to insert multiple sibling items/subtrees in order. Without before/after/into it goes at the end of the top level; pass into=<key> to add under an existing item. Use `%ref` handles (starting with `%`, e.g. `%step1`) to wire prerequisites between items created in the same call. Prefer one bulk call over repeated single adds when creating a subtree or multiple siblings. Use without being asked for work that outlives the chat, needs a human (a decision, input, or review), changes the shape of the work, or blocks or is blocked by something; put it under the most closely related item. Execution steps stay in your own todo list; when unsure, add a note instead. Returns the added item(s) and their full added subtree(s) as a text tree (see noggin_show).",
    inputSchema: schemaWithNoggin({
      properties: {
        ...ADD_NODE_PROPERTIES,
        children: {
          type: "array",
          items: ADD_NODE_SCHEMA,
          description: "nested child items to create under this item in order"
        },
        items: {
          type: "array",
          items: ADD_NODE_SCHEMA,
          description: "sibling items (each optionally with nested children) to create in order at the placement; mutually exclusive with top-level item fields"
        },
        ...PLACEMENT_PROPS
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const placement = placementFrom(input, { required: false });
      const attr = attributionOf(by, byName);
      if (input.items !== void 0) {
        for (const k of KNOWN_ADD_NODE_KEYS) {
          if (input[k] !== void 0) {
            throw new Error("items cannot be combined with top-level item fields");
          }
        }
        if (!Array.isArray(input.items) || input.items.length === 0) {
          throw new Error("items must be a non-empty array");
        }
        const items = input.items.map((node2, i) => normalizeMcpAddNode(node2, `items[${i}]`));
        return verbs.add(noggin, { items, placement, ...attr }, ctx);
      }
      const title = typeof input.title === "string" ? input.title.trim() : "";
      if (!title) throw new Error("title is required");
      const node = { title };
      if (input.description !== void 0) node.description = input.description;
      if (input.ref !== void 0) node.ref = input.ref;
      if (input.status !== void 0) node.status = input.status;
      if (input.paused !== void 0) node.paused = input.paused;
      if (input.notes !== void 0) node.notes = input.notes;
      if (input.attachments !== void 0) node.attachments = input.attachments;
      if (input.prerequisites !== void 0) node.prerequisites = input.prerequisites;
      if (input.children !== void 0) {
        if (!Array.isArray(input.children)) throw new Error("children must be an array");
        node.children = input.children.map((c, i) => normalizeMcpAddNode(c, `children[${i}]`));
      }
      return verbs.add(noggin, { ...node, placement, ...attr }, ctx);
    },
    format: (data) => formatAddResult(data)
  },
  {
    name: "noggin_done",
    description: `Mark an item done (appends a "closed" note). Idempotent. Use when you finish the work an item tracks; add a closing note only if the outcome isn't obvious from the title. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: { key: KEY_PROP, ...CLOSE_FLAGS }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => verbs.done(noggin, {
      key: input.key,
      force: input.force === true,
      closeAll: input.closeAll === true,
      ...attributionOf(by, byName)
    }, ctx),
    format: changedItem
  },
  {
    name: "noggin_edit",
    description: `Idempotent mutation of an item's status, pause, archive, title, description, prerequisites (items that must be done before it), and/or attachments (files or URLs). status: draft, pending (not started), in_progress, or done (closes like noggin_done). paused: true sets the item aside until resumed (false), keeping its status. archived: true shelves the item in place until unarchived (false), keeping its status; pass subtree=true to apply to descendants too, or force=true to archive a parent alone despite unarchived descendants. Pass at least one of status, paused, archived, title, description, addPrerequisites, removePrerequisites, addAttachments, or removeAttachments. Set in_progress when you start work on an item. When you're stuck on the user or something external, add that as an item and make it a prerequisite here. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: {
        key: KEY_PROP,
        status: { type: "string", enum: ["draft", "pending", "in_progress", "done"], description: "new status" },
        paused: { type: "boolean", description: "true pauses the item, false resumes it; a done item can't be paused" },
        archived: { type: "boolean", description: "true archives the item, false unarchives it; leaves status and pause intact" },
        subtree: { type: "boolean", description: "apply archived to descendants too (only valid with archived)" },
        title: { type: "string", description: "new title (rename)" },
        description: { type: "string", description: "multi-line Markdown description for the item (pass empty string to clear)" },
        addPrerequisites: {
          type: "array",
          items: { type: "string" },
          description: "keys of items that must be done before this one (a link key adds the linked item); loops are refused"
        },
        removePrerequisites: {
          type: "array",
          items: { type: "string" },
          description: "keys of prerequisites to remove (applied before adds)"
        },
        addAttachments: {
          type: "array",
          items: {
            type: "object",
            required: ["target"],
            properties: {
              target: { type: "string", description: "URL (https://..., file:///...), ~/..., or repo-relative POSIX file path" },
              label: { type: "string", description: "optional single-line display label" }
            },
            additionalProperties: false
          },
          description: "files or URLs to attach (deduplicated by target; re-adding with a label updates it)"
        },
        removeAttachments: {
          type: "array",
          items: { type: "string" },
          description: "attachment target strings to remove (applied before adds)"
        },
        ...CLOSE_FLAGS
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const hasStatus = input.status !== void 0;
      const hasPaused = typeof input.paused === "boolean";
      const hasArchived = typeof input.archived === "boolean";
      const rawTitle = typeof input.title === "string" ? input.title : void 0;
      const hasTitle = typeof rawTitle === "string" && rawTitle.trim() !== "";
      const hasDescription = typeof input.description === "string";
      const hasPrerequisites = (input.addPrerequisites?.length ?? 0) > 0 || (input.removePrerequisites?.length ?? 0) > 0;
      const hasAttachments = (input.addAttachments?.length ?? 0) > 0 || (input.removeAttachments?.length ?? 0) > 0;
      if (!hasStatus && !hasPaused && !hasArchived && !hasTitle && !hasDescription && !hasPrerequisites && !hasAttachments) {
        throw new Error("pass at least one of status, paused, archived, title, description, addPrerequisites, removePrerequisites, addAttachments, or removeAttachments");
      }
      return verbs.edit(noggin, {
        key: input.key,
        status: input.status,
        paused: hasPaused ? input.paused : void 0,
        archived: hasArchived ? input.archived : void 0,
        subtree: input.subtree === true,
        title: hasTitle ? rawTitle : void 0,
        description: hasDescription ? input.description : void 0,
        addPrerequisites: input.addPrerequisites,
        removePrerequisites: input.removePrerequisites,
        addAttachments: input.addAttachments,
        removeAttachments: input.removeAttachments,
        force: input.force === true,
        closeAll: input.closeAll === true,
        ...attributionOf(by, byName)
      }, ctx);
    },
    format: changedItem
  },
  {
    name: "noggin_note",
    description: `Append a timestamped note to an item. Use when you learn something about it (a decision, a finding, an approach ruled out), and for a handoff note when you leave it partway through. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ["key", "text"],
      properties: {
        key: KEY_PROP,
        text: { type: "string", description: "note body (free-form)" }
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const text = String(input.text ?? "");
      if (!text.trim()) throw new Error("text is required");
      return verbs.note(noggin, { key: input.key, text, ...attributionOf(by, byName) }, ctx);
    },
    format: changedItem
  },
  {
    name: "noggin_move",
    description: `Relocate an item. Exactly one of before/after/into is required. ${CHANGED_ITEM}`,
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: { key: KEY_PROP, ...PLACEMENT_PROPS }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => verbs.move(noggin, {
      key: input.key,
      placement: placementFrom(input, { required: true }),
      ...attributionOf(by, byName)
    }, ctx),
    format: changedItem
  },
  {
    name: "noggin_delete",
    description: "Remove an item, or remove a link (deleting a link removes only that placement). Pass recursive=true if the item has descendants. Deleting an item also removes every link to it or to anything under it. Ask the user first before deleting an item that has notes or children. Returns one sentence saying what was deleted.",
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: {
        key: KEY_PROP,
        recursive: { type: "boolean", description: "also delete descendants" }
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const k = String(input.key ?? "").trim();
      if (!k) throw new Error("key is required");
      return verbs.delete(noggin, { key: k, recursive: input.recursive === true, ...attributionOf(by, byName) }, ctx);
    },
    format: (data) => formatDeleteResult(data)
  },
  {
    name: "noggin_link",
    description: `Show an existing item in a second place: a link is the same item, not a copy. Default placement is the end of the top level. Remove a link with noggin_delete on the link's key. Returns the new link as a one-entry text tree.`,
    inputSchema: schemaWithNoggin({
      required: ["key"],
      properties: {
        key: { type: "string", description: "key of the item to link to (a link key links to its target item)" },
        ...PLACEMENT_PROPS
      }
    }),
    handler: (input, noggin, by, _settings, byName, ctx) => {
      const k = String(input.key ?? "").trim();
      if (!k) throw new Error("key is required");
      return verbs.link(noggin, { key: k, placement: placementFrom(input, { required: false }), ...attributionOf(by, byName) }, ctx);
    },
    format: changedItem
  },
  {
    name: "noggin_title",
    description: "Read, set, or clear this noggin's optional single-line display title. Omit `set` to read the current title; pass `set` to update it (an empty string clears it).",
    inputSchema: schemaWithNoggin({
      properties: {
        set: { type: "string", description: "new single-line title for the noggin; an empty string clears it" }
      }
    }),
    handler: async (input, noggin, _by, _settings, _byName, ctx) => {
      if (input.set !== void 0) {
        if (typeof input.set !== "string") throw new Error("set must be a string");
        return verbs.setTitle(noggin, { title: input.set }, ctx);
      }
      return { title: noggin.title || "" };
    },
    format: (data) => data.title || "(no title)"
  },
  {
    name: "noggin_instructions",
    description: "Read or change the instructions (markdown) for how agents keep noggins up to date. Two layers: `noggin` (this noggin's own, stored in the noggin file) and `user` (the user's, for all their noggins). With neither replace nor append, returns both layers. With one of them, changes the named layer and returns both. When the user corrects how you keep the noggin, append the lesson to the `noggin` layer; use `user` only when they say it applies everywhere.",
    inputSchema: schemaWithNoggin({
      properties: {
        layer: { type: "string", enum: ["noggin", "user"], description: "which layer to change; required with replace or append" },
        replace: { type: "string", description: "replace the layer's instructions with this markdown; an empty string clears them" },
        append: { type: "string", description: "add this markdown to the layer as a new paragraph" }
      }
    }),
    handler: instructionsHandler,
    format: (data) => JSON.stringify(data, null, 2)
  },
  {
    name: "noggin_skill",
    description: "List available noggin skills, load one skill's full instructions, or (only when the user explicitly asks) save or delete custom skills in the `noggin` or `user` layer. Omit `name` to list all skills resolved across This noggin > All my noggins > Built-in. Pass `name` alone to load a skill's recipe. Pass `layer`, `name`, and `body` (plus optional `description`, `scope`, `appliesTo`, `renameFrom`) to create/update a custom skill, or `layer`, `name`, and `delete: true` to remove one. Built-in skills are read-only.",
    inputSchema: schemaWithNoggin({
      properties: {
        name: { type: "string", description: "skill name (lowercase kebab-case, e.g. `status`, `plan`, `build`, `validate`, `close`, `explain`, or a custom name); omit to list available skills" },
        layer: { type: "string", enum: ["noggin", "user"], description: "target layer when saving or deleting a custom skill (`noggin` for this noggin, `user` for all your noggins); omit when reading" },
        description: { type: "string", description: "single-line summary shown in menus and skill catalogs (when saving)" },
        scope: { type: "string", enum: ["noggin", "item", "both"], description: "where the skill can be invoked when saving (defaults to `noggin`)" },
        appliesTo: {
          type: "object",
          additionalProperties: false,
          description: "which items the skill is offered on (when saving; needs scope `item` or `both`). Leave out a condition that doesn't matter; every condition given must match. Saving replaces the whole skill, so pass this again to keep it",
          properties: {
            status: { type: "array", items: { type: "string", enum: ["draft", "pending", "in_progress", "done"] }, description: "the item has one of these statuses" },
            waiting: { type: "boolean", description: "whether the item has a prerequisite that isn't done, whatever its status" },
            paused: { type: "boolean", description: "whether the item is paused" },
            archived: { type: "boolean", description: "whether the item is archived" }
          }
        },
        body: { type: "string", description: "markdown instructions for the skill (required when saving)" },
        renameFrom: { type: "string", description: "existing skill name in `layer` to rename in place while preserving order (when saving)" },
        delete: { type: "boolean", description: "set true (with `layer` and `name`) to delete a custom skill" }
      }
    }),
    handler: skillHandler,
    format: (data) => {
      if (data.saved) {
        const where = data.layer === "user" ? "all my noggins" : "this noggin";
        const base = `Saved skill \`${data.saved.name}\` (${where}, scope: ${formatSkillReach(data.saved)}).`;
        return data.hidesBuiltin ? `${base}
Warning: \`${data.saved.name}\` has the same name as a built-in skill and hides it until deleted or renamed.` : base;
      }
      if (data.deleted) {
        const where = data.layer === "user" ? "all my noggins" : "this noggin";
        return `Deleted skill \`${data.deleted}\` from ${where}.`;
      }
      if (data.skill) return formatSkillMarkdown(data.skill);
      if (!data.skills?.length) return "(no skills available)";
      return data.skills.map((s) => `- ${s.name} (${s.layer}, scope: ${formatSkillReach(s)}) \u2014 ${s.description}`).join("\n");
    }
  },
  {
    name: "noggin_where",
    description: "Return the canonical location string of the given noggin (echoes back the `noggin` parameter, useful for confirming the value the server interpreted).",
    inputSchema: schemaWithNoggin(),
    handler: (_input, noggin) => noggin.describe(),
    format: (data) => String(data)
  },
  {
    name: "noggin_copy",
    description: "Append every item from `from` into `to` (whole-noggin, append-only). New keys are generated; notes, status, pause, and createdAt timestamps are preserved verbatim. Use to migrate a noggin between locations or duplicate a tree under one root.",
    inputSchema: {
      type: "object",
      required: ["from", "to"],
      properties: {
        from: { type: "string", description: "canonical location of the SOURCE noggin (read-only)" },
        to: { type: "string", description: "canonical location of the DESTINATION noggin (mutated)" }
      },
      additionalProperties: false
    },
    // Two noggins, neither of them the standard `noggin` arg, so we
    // bypass the single-noggin dispatch path and open both ourselves.
    skipNoggin: true,
    handler: async (input, _noggin, by, _settings, byName) => {
      const fromLoc = typeof input.from === "string" ? input.from.trim() : "";
      const toLoc = typeof input.to === "string" ? input.to.trim() : "";
      if (!fromLoc) throw new Error("`from` is required: the source noggin location");
      if (!toLoc) throw new Error("`to` is required: the destination noggin location");
      const source = await openNogginByLocation(fromLoc);
      const dest = await openNogginByLocation(toLoc);
      return verbs.copy(source, dest, attributionOf(by, byName));
    },
    format: (data) => `Copied ${data.copied} item${data.copied === 1 ? "" : "s"}.`
  },
  {
    name: "noggin_notify",
    description: "Post (or dismiss) an asynchronous notification from this chat, shown in the noggin canvas \u2014 attached directly under an item (when `itemKey` is given) or at the noggin level (when omitted). Use whenever a skill or task finishes for user review/wrap-up, surfaces an actionable result, or hits a decision fork \u2014 whether this is a main chat or a nested one; post the notification and end your turn cleanly. Reserve it for real outcomes and checkpoints; progress goes on the running card instead. Pass `choices` for quick-reply buttons or direct wrap-up actions (`reply`, `close_item`, `archive_session`, `close_and_archive`), and `fields` to ask several questions, let the user pick several answers, or offer more than 6. The answer arrives as the user's next message, or pass `wait: true` to get it as this call's result. It stays up until the user answers or dismisses it, or you replace or clear it. Pass `dismiss: true` to clear prior pending notifications from this chat. Pass `running: true` instead to show that you're working: it puts up or updates a quiet running card that clears by itself when your work ends. Use it when the user typed a request about an item and you start on it, and to post a one-line status (`summary`) with your first tool call and then about every two minutes during any work that has a running card, including skills and replies sent from the noggin.",
    inputSchema: schemaWithNoggin({
      properties: {
        itemKey: { type: "string", description: "optional item key to anchor this notification under; omit for a noggin-level notification" },
        summary: { type: "string", description: "single-line headline shown on the collapsed notification bar (required unless `dismiss` or `running`). With `running: true`, one line on what's done and what you're doing now; it replaces the last one. Always pass it, from the first call on: until you do, the card says only \"Working\". At the start, say what you're looking into or about to do, specific to the request" },
        body: { type: "string", description: "optional short Markdown detail shown when the user expands the notification card" },
        choices: {
          type: "array",
          maxItems: 6,
          description: "optional quick action/reply buttons (up to 6; with more, nothing is posted and you get an error)",
          items: {
            type: "object",
            properties: {
              label: { type: "string", description: 'short button label. Required for `reply`. Leave it out for the other actions, whose labels are fixed: "Done" (`close_item`), "Archive" (`archive_session`), "Done & Archive" (`close_and_archive`)' },
              description: { type: "string", description: "what will happen if the user clicks this, shown as the button's tooltip. Give one for every `reply` whose label doesn't fully say what you'll do. The other actions have a default one" },
              action: {
                type: "string",
                enum: ["reply", "close_item", "archive_session", "close_and_archive"],
                description: "what clicking this button does (defaults to `reply` \u2014 sends `reply ?? label` back to this chat; `close_item` marks `itemKey` done; `archive_session` archives this chat, or the whole session with its nested chats when this is its main chat; `close_and_archive` does both)"
              },
              reply: { type: "string", description: "optional custom message sent back to this chat when `action` is `reply` (defaults to `label`)" },
              primary: { type: "boolean", description: "mark the single recommended button to surface on the collapsed 1-row bar" }
            },
            additionalProperties: false
          }
        },
        fields: {
          type: "array",
          description: "optional questions, in order, with no limit. The user can leave any unanswered, and answer all but `text` in their own words. One `select` with up to 6 options, or one `boolean`, shows as buttons; anything else shows as a form. Can be combined with `choices`",
          items: {
            type: "object",
            required: ["name", "type"],
            properties: {
              name: { type: "string", description: "names the answer; unique within `fields`" },
              type: { type: "string", enum: ["select", "multiselect", "boolean", "text", "number"], description: "`select`: pick one of `options`. `multiselect`: pick any number of them. `boolean`: yes or no" },
              label: { type: "string", description: "the question, shown instead of `name`" },
              description: { type: "string", description: "help text shown with it" },
              options: {
                type: "array",
                description: "suggested answers. Required for `select` and `multiselect`",
                items: {
                  type: "object",
                  required: ["value"],
                  properties: {
                    value: { type: "string", description: "the answer you get if the user picks this" },
                    label: { type: "string", description: "shown instead of `value`" },
                    description: { type: "string", description: "what picking it means, when the label doesn't fully say" }
                  },
                  additionalProperties: false
                }
              },
              default: { description: "answer filled in to begin with: an option's `value`, a list of them for `multiselect`, true or false, text, or a number. With buttons, it's the highlighted one" }
            },
            additionalProperties: false
          }
        },
        wait: { type: "boolean", description: "set true to wait for the user, and get the answer as this call's result instead of as their next message. Only when you can't usefully end your turn. Never replaces another notification" },
        allowReply: { type: "boolean", description: 'show a freeform "Reply to chat\u2026" input inside the expanded card (defaults to true; set false for pure FYI notifications)' },
        replace: { type: "boolean", description: "replace any earlier pending notification from this chat for the same `(noggin, itemKey)` (defaults to true)" },
        dismiss: { type: "boolean", description: "set true to dismiss this chat's pending notification(s) instead of posting" },
        id: { type: "string", description: "optional specific notification id to dismiss (only with `dismiss: true`)" },
        running: { type: "boolean", description: "set true to show that you're working on `itemKey` (or on the noggin as a whole, without one) instead of posting a notification, or to update the `summary` shown there. Skills and replies sent from the noggin show their card by themselves, but still need progress updates. Combine with `dismiss: true` when the user has just answered your notification there" },
        skill: { type: "string", description: "with `running: true`: the noggin skill you're running, if any; it names the card" }
      }
    }),
    handler: async (input, noggin, by, _settings, byName, ctx, byMeta) => {
      const store = ctx?.notifications;
      if (!store) throw new Error("notifications are not available in this host");
      const itemKey = typeof input.itemKey === "string" && input.itemKey.trim() ? input.itemKey.trim() : void 0;
      if (input.dismiss === true) {
        const id = typeof input.id === "string" && input.id.trim() ? input.id.trim() : void 0;
        const result = await store.dismiss({
          ...id ? { id } : {},
          kind: "notification",
          nogginUri: noggin.location,
          collaboratorId: by,
          ..."itemKey" in input ? { itemKey: itemKey ?? null } : {},
          ...id ? {} : { keepWaiting: true }
        });
        if (input.running !== true) return { kind: "dismissed", ...result };
      }
      const summary = typeof input.summary === "string" ? input.summary.replace(/[\r\n]+/g, " ").trim() : "";
      if (input.running === true) {
        if (itemKey && !noggin.findByKey(itemKey)) throw new Error(`item '${itemKey}' not found in ${noggin.location}`);
        if (typeof ctx.declareRunning !== "function") return { kind: "running-unsupported" };
        await ctx.declareRunning({
          nogginUri: noggin.location,
          ...itemKey ? { itemKey } : {},
          chat: {
            collaboratorId: by,
            ...byName ? { collaboratorName: byName } : {},
            ...byMeta?.sessionLink ? { sessionLink: byMeta.sessionLink } : {},
            ...typeof byMeta?.isNestedSession === "boolean" ? { isNestedSession: byMeta.isNestedSession } : {}
          },
          summary,
          skillName: typeof input.skill === "string" ? input.skill : void 0
        });
        return { kind: "running", ...itemKey ? { itemKey } : {} };
      }
      if (!summary) throw new Error("`summary` is required when posting a notification (or pass `dismiss: true`)");
      if (itemKey && !noggin.findByKey(itemKey)) {
        throw new Error(`item '${itemKey}' not found in ${noggin.location}`);
      }
      if (input.wait === true && input.allowReply === false && !input.choices?.length && !input.fields?.length) {
        throw new Error("`wait` needs something the user can answer: `fields`, `choices`, or a reply");
      }
      const wait = input.wait === true ? ctx.waitAs : void 0;
      const notification = await store.post({
        nogginUri: noggin.location,
        ...itemKey ? { itemKey } : {},
        collaboratorId: by,
        ...byName ? { collaboratorName: byName } : {},
        ...byMeta?.sessionLink ? { sessionLink: byMeta.sessionLink } : {},
        ...typeof byMeta?.isNestedSession === "boolean" ? { isNestedSession: byMeta.isNestedSession } : {},
        summary,
        ...typeof input.body === "string" && input.body.trim() ? { body: input.body.trim() } : {},
        ...Array.isArray(input.choices) ? { choices: input.choices } : {},
        ...input.fields !== void 0 ? { fields: input.fields } : {},
        ...wait ? { wait } : {},
        ...typeof input.allowReply === "boolean" ? { allowReply: input.allowReply } : {},
        ...typeof input.replace === "boolean" ? { replace: input.replace } : {}
      });
      if (!wait) ctx.onPosted?.({ nogginUri: noggin.location, ...itemKey ? { itemKey } : {}, within: ancestorKeys(noggin, itemKey) });
      return { kind: "posted", notification, ...input.wait === true ? { waiting: Boolean(wait) } : {} };
    },
    format: (data) => {
      if (data.kind === "dismissed") {
        const n = data.dismissedIds?.length ?? 0;
        return n === 0 ? "No matching pending notifications to dismiss." : `Dismissed ${n} notification${n === 1 ? "" : "s"}.`;
      }
      if (data.kind === "running") return `Showing ${data.itemKey ? `item ${data.itemKey}` : "the noggin"} as running until your work ends.`;
      if (data.kind === "running-unsupported") return "This host can't show running cards. Carry on without one, and don't post progress.";
      const ntf = data.notification;
      const scope = ntf.itemKey ? `item ${ntf.itemKey}` : "noggin";
      const posted = `Posted notification ${ntf.id} on ${scope}: "${ntf.summary}"`;
      return data.waiting === false ? `${posted}

This host can't wait for the answer, so don't expect one from this call.` : posted;
    }
  },
  {
    name: "noggin_providers",
    description: "List providers registered in this MCP server (e.g. file://). Useful for discovering what location forms the server accepts.",
    // No `noggin` param: this verb introspects the server itself, not a noggin.
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    handler: () => providers.list(),
    format: (data) => data.map((p) => `${p.scheme}://`).join("\n"),
    skipNoggin: true
  }
].map(rejectUnknownArguments);
function ancestorKeys(noggin, key) {
  const keys = [];
  for (let at = key && noggin.findByKey(key)?.parentKey; at; at = noggin.findByKey(at)?.parentKey) keys.push(at);
  return keys;
}
var verbOf = (name) => name.replace(/^noggin_/, "").replace(/_/g, "-");
function activityOf(tool, input, noggin) {
  const seenAt = (/* @__PURE__ */ new Date()).toISOString();
  const entry = tool.name === "noggin_show" && typeof input?.key === "string" ? noggin?.findByKey(input.key.trim()) : null;
  return {
    seenAt,
    ...entry ? { reading: { nogginUri: noggin.location, key: entry.linkTo ?? entry.key, at: seenAt } } : {}
  };
}
function toolResultText(tool, data, input = {}) {
  return tool.format ? tool.format(data, input) : JSON.stringify(data, null, 2);
}
function toolErrorText(name, error2) {
  const verb = verbOf(name);
  const { error: e } = formatError2({ verb, error: error2 });
  return formatErrorText({ ...e, message: mcpErrorMessage({ verb, ...e }) });
}

// mcp/noggin-mcp.mjs
import fs5 from "node:fs";
import os4 from "node:os";
import path5 from "node:path";
import url2 from "node:url";

// mcp/package.json
var package_default = {
  name: "noggin-mcp",
  version: "0.29.1",
  description: "stdio Model Context Protocol server for noggin \u2014 exposes the noggin verbs to MCP-capable agent hosts (Claude Code, Codex CLI, Copilot CLI, Cursor, VS Code).",
  type: "module",
  bin: {
    "noggin-mcp": "./dist/noggin-mcp.mjs"
  },
  main: "./dist/noggin-mcp.mjs",
  files: [
    "dist",
    "README.md",
    "LICENSE"
  ],
  engines: {
    node: ">=22.16"
  },
  dependencies: {
    "@modelcontextprotocol/sdk": "^1.0.0"
  },
  devDependencies: {
    "@noggin/engine": "file:../engine",
    "@noggin/settings": "file:../settings",
    esbuild: "^0.25.12"
  },
  scripts: {
    test: "node --check noggin-mcp.mjs && node --test test/*.test.mjs",
    build: "node ../scripts/build-mcp-bundle.mjs --source mcp noggin-mcp.mjs dist/noggin-mcp.mjs",
    prepack: "npm run build"
  },
  keywords: [
    "noggin",
    "mcp",
    "model-context-protocol",
    "agent",
    "todo",
    "working-memory"
  ],
  author: "dornstein",
  license: "MIT",
  repository: {
    type: "git",
    url: "git+https://github.com/dornstein/noggin.git",
    directory: "mcp"
  },
  homepage: "https://github.com/dornstein/noggin#readme",
  bugs: {
    url: "https://github.com/dornstein/noggin/issues"
  }
};

// mcp/noggin-mcp.mjs
var PKG = { name: "noggin-mcp", version: package_default.version };
function releasePluginCwd(scriptPath) {
  try {
    const scriptDir = path5.dirname(path5.resolve(scriptPath));
    const pluginRoot = path5.resolve(scriptDir, "..", "..");
    const isPlugin = fs5.existsSync(path5.join(pluginRoot, "plugin.json")) || fs5.existsSync(path5.join(pluginRoot, ".codex-plugin", "plugin.json"));
    if (!isPlugin) return;
    const norm = (p) => {
      const resolved = fs5.existsSync(p) ? fs5.realpathSync(p) : path5.resolve(p);
      return process.platform === "win32" ? resolved.toLowerCase() : resolved;
    };
    const root = norm(pluginRoot);
    const cwd = norm(process.cwd());
    if (cwd === root || cwd.startsWith(root + path5.sep)) {
      process.chdir(os4.homedir());
    }
  } catch {
  }
}
if (typeof process !== "undefined" && Array.isArray(process.argv) && process.argv[1] && import.meta.url === url2.pathToFileURL(process.argv[1]).href) {
  releasePluginCwd(process.argv[1]);
  const server = new Server(PKG, { capabilities: { tools: {} } });
  const { openFileSettingsStore: openFileSettingsStore2 } = await Promise.resolve().then(() => (init_file_store(), file_store_exports));
  const { openStateDb: openStateDb2 } = await Promise.resolve().then(() => (init_state_db(), state_db_exports));
  const { reconcileStaleItemNotifications: reconcileStaleItemNotifications2 } = await Promise.resolve().then(() => (init_notifications(), notifications_exports));
  const settings = openFileSettingsStore2({
    onError: (error2) => {
      process.stderr.write(`noggin-mcp: settings: ${error2.message}
`);
    }
  });
  const state = openStateDb2({
    onError: (error2) => {
      process.stderr.write(`noggin-mcp: ${error2.message}
`);
    }
  });
  const notifications = state.cards;
  const ITEM_LIFECYCLE_TOOLS = /* @__PURE__ */ new Set(["noggin_done", "noggin_edit", "noggin_delete"]);
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args = {} } = request.params;
    const tool = TOOLS.find((t) => t.name === name);
    const by = `agent:${server.getClientVersion()?.name || "mcp"}`;
    if (!tool) {
      return { isError: true, content: [{ type: "text", text: toolErrorText(name, new Error(`unknown tool: ${name}`)) }] };
    }
    try {
      let data;
      let noggin;
      if (tool.skipNoggin) {
        data = await tool.handler(args, void 0, by, settings, void 0, { notifications });
      } else {
        const location = typeof args.noggin === "string" ? args.noggin.trim() : "";
        if (!location) throw new Error('`noggin` parameter is required: pass the canonical location of the noggin to operate on (e.g. "~/.noggin.yaml")');
        noggin = await openNogginByLocation(location, { watch: true });
        const trackLifecycle = ITEM_LIFECYCLE_TOOLS.has(tool.name);
        const beforeStates = trackLifecycle ? new Map(noggin.items.filter((it) => !it.linkTo).map((it) => [it.key, { status: it.status, archived: Boolean(it.archived) }])) : null;
        data = await tool.handler(args, noggin, by, settings, void 0, { notifications });
        if (beforeStates) {
          const justClosedKeys = /* @__PURE__ */ new Set();
          const justArchivedKeys = /* @__PURE__ */ new Set();
          for (const it of noggin.items) {
            if (it.linkTo) continue;
            const prev = beforeStates.get(it.key);
            if (!prev) continue;
            if (prev.status !== "done" && it.status === "done") justClosedKeys.add(it.key);
            if (!prev.archived && it.archived === true) justArchivedKeys.add(it.key);
          }
          await reconcileStaleItemNotifications2(notifications, noggin.location, noggin.items, {
            ...justClosedKeys.size > 0 ? { justClosedKeys } : {},
            ...justArchivedKeys.size > 0 ? { justArchivedKeys } : {}
          }).catch(() => {
          });
        }
      }
      void state.collaborators.save(by, activityOf(tool, args, noggin)).catch(() => {
      });
      return { content: [{ type: "text", text: toolResultText(tool, data, args) }] };
    } catch (err) {
      return { isError: true, content: [{ type: "text", text: toolErrorText(name, err) }] };
    }
  });
  const cleanup = () => {
    settings.dispose();
    state.dispose();
    void disposeCachedNoggins();
  };
  server.onclose = cleanup;
  process.stdin.once("end", cleanup);
  process.stdin.once("close", cleanup);
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
export {
  TOOLS,
  releasePluginCwd
};
