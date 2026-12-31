/* Bundled minimal SQLite slice of drizzle-orm@1.0.0-rc.6 (Apache-2.0, Copyright Drizzle Team). See ./LICENSE.drizzle-orm.txt */
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: !0 });
}, __copyProps = (to, from, except2, desc2) => {
  if (from && typeof from == "object" || typeof from == "function")
    for (let key of __getOwnPropNames(from))
      !__hasOwnProp.call(to, key) && key !== except2 && __defProp(to, key, { get: () => from[key], enumerable: !(desc2 = __getOwnPropDesc(from, key)) || desc2.enumerable });
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: !0 }), mod);

// <stdin>
var stdin_exports = {};
__export(stdin_exports, {
  desc: () => desc,
  drizzle: () => drizzle,
  integer: () => integer,
  sqliteTable: () => sqliteTable,
  text: () => text
});
module.exports = __toCommonJS(stdin_exports);

// quick-start/node_modules/drizzle-orm/entity.js
var entityKind = /* @__PURE__ */ Symbol.for("drizzle:entityKind");
var kindsByConstructor = /* @__PURE__ */ new WeakMap();
function collectKinds(ctor) {
  let kinds = /* @__PURE__ */ new Set();
  for (let cls = ctor; cls; cls = Object.getPrototypeOf(cls)) entityKind in cls && kinds.add(cls[entityKind]);
  return kindsByConstructor.set(ctor, kinds), kinds;
}
var nativeHasInstance = Function.prototype[Symbol.hasInstance];
function is(value, type) {
  if (nativeHasInstance.call(type, value)) return !0;
  if (value === null || typeof value != "object") return !1;
  let ctor = Object.getPrototypeOf(value)?.constructor;
  return typeof ctor != "function" ? !1 : (kindsByConstructor.get(ctor) ?? collectKinds(ctor)).has(type[entityKind]);
}
function entityKindsOf(value) {
  if (value === null || typeof value != "object") return;
  let ctor = Object.getPrototypeOf(value)?.constructor;
  if (typeof ctor == "function")
    return kindsByConstructor.get(ctor) ?? collectKinds(ctor);
}

// quick-start/node_modules/drizzle-orm/column-common.js
var OriginalColumn = /* @__PURE__ */ Symbol.for("drizzle:OriginalColumn");

// quick-start/node_modules/drizzle-orm/column.js
var noop = (v) => v;
noop.isNoop = !0;
var Column = class {
  static [entityKind] = "Column";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  codec;
  name;
  keyAsName;
  primary;
  notNull;
  default;
  defaultFn;
  onUpdateFn;
  hasDefault;
  isUnique;
  uniqueName;
  uniqueType;
  dataType;
  columnType;
  enumValues = void 0;
  generated = void 0;
  generatedIdentity = void 0;
  length;
  isLengthExact;
  isAlias;
  /** @internal */
  config;
  /** @internal */
  table;
  /** @internal */
  onInit() {
  }
  constructor(table, config) {
    this.config = config, this.onInit(), this.table = table, this.name = config.name, this.isAlias = !1, this.keyAsName = config.keyAsName, this.notNull = config.notNull, this.default = config.default, this.defaultFn = config.defaultFn, this.onUpdateFn = config.onUpdateFn, this.hasDefault = config.hasDefault, this.primary = config.primaryKey, this.isUnique = config.isUnique, this.uniqueName = config.uniqueName, this.uniqueType = config.uniqueType, this.dataType = config.dataType, this.columnType = config.columnType, this.generated = config.generated, this.generatedIdentity = config.generatedIdentity, this.length = config.length, this.isLengthExact = config.isLengthExact;
  }
  mapFromDriverValue = noop;
  mapToDriverValue = noop;
  /** @internal */
  postBuild() {
    return this;
  }
  /** @internal */
  shouldDisableInsert() {
    return this.config.generated !== void 0 && this.config.generated.type !== "byDefault";
  }
  /** @internal */
  [OriginalColumn]() {
    return this;
  }
};

// quick-start/node_modules/drizzle-orm/errors.js
var DrizzleError = class extends Error {
  static [entityKind] = "DrizzleError";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor({ message, cause }) {
    super(message), this.name = "DrizzleError", this.cause = cause;
  }
}, DrizzleQueryError = class DrizzleQueryError2 extends Error {
  query;
  params;
  cause;
  static [entityKind] = "DrizzleQueryError";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(query, params, cause) {
    super(params ? `Failed query: ${query}
params: ${params}` : `Failed query: ${query}`), this.query = query, this.params = params, this.cause = cause, this.name = "DrizzleQueryError", Error.captureStackTrace(this, DrizzleQueryError2), cause && (this.cause = cause);
  }
}, TransactionRollbackError = class extends DrizzleError {
  static [entityKind] = "TransactionRollbackError";
  constructor() {
    super({ message: "Rollback" }), this.name = "TransactionRollbackError";
  }
};

// quick-start/node_modules/drizzle-orm/table.utils.js
var TableName = /* @__PURE__ */ Symbol.for("drizzle:Name"), TableSchema = /* @__PURE__ */ Symbol.for("drizzle:Schema"), TableColumns = /* @__PURE__ */ Symbol.for("drizzle:Columns"), ExtraConfigColumns = /* @__PURE__ */ Symbol.for("drizzle:ExtraConfigColumns"), OriginalName = /* @__PURE__ */ Symbol.for("drizzle:OriginalName"), BaseName = /* @__PURE__ */ Symbol.for("drizzle:BaseName"), IsAlias = /* @__PURE__ */ Symbol.for("drizzle:IsAlias"), Qualifier = /* @__PURE__ */ Symbol.for("drizzle:Qualifier"), ExtraConfigBuilder = /* @__PURE__ */ Symbol.for("drizzle:ExtraConfigBuilder");

// quick-start/node_modules/drizzle-orm/table.js
var IsDrizzleTable = /* @__PURE__ */ Symbol.for("drizzle:IsDrizzleTable"), Table = class {
  static [entityKind] = "Table";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  static Symbol = {
    Name: TableName,
    Schema: TableSchema,
    OriginalName,
    Columns: TableColumns,
    ExtraConfigColumns,
    BaseName,
    IsAlias,
    ExtraConfigBuilder
  };
  /**
  * @internal
  * Can be changed if the table is aliased.
  */
  [TableName];
  /**
  * @internal
  * Used to store the original name of the table, before any aliasing.
  */
  [OriginalName];
  /** @internal */
  [TableSchema];
  /** @internal */
  [TableColumns];
  /** @internal */
  [ExtraConfigColumns];
  /**
  *  @internal
  * Used to store the table name before the transformation via the `tableCreator` functions.
  */
  [BaseName];
  /** @internal */
  [IsAlias] = !1;
  /** @internal */
  [IsDrizzleTable] = !0;
  /** @internal */
  [ExtraConfigBuilder] = void 0;
  constructor(name, schema, baseName) {
    this[TableName] = this[OriginalName] = name, this[TableSchema] = schema, this[BaseName] = baseName;
  }
};
function getTableName(table) {
  return table[TableName];
}

// quick-start/node_modules/drizzle-orm/sql/common-chunks.js
var StringChunk = class {
  value;
  static [entityKind] = "StringChunk";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(value) {
    this.value = value;
  }
}, commonStringChunks = {
  ", ": new StringChunk(", "),
  " ": new StringChunk(" "),
  "(": new StringChunk("("),
  ")": new StringChunk(")"),
  "((": new StringChunk("(("),
  "))": new StringChunk("))"),
  "), (": new StringChunk("), ("),
  ".": new StringChunk("."),
  default: new StringChunk("default"),
  null: new StringChunk("null"),
  "1 = 0": new StringChunk("1 = 0"),
  "1 = 1": new StringChunk("1 = 1"),
  " = ": new StringChunk(" = "),
  " <> ": new StringChunk(" <> "),
  " > ": new StringChunk(" > "),
  " >= ": new StringChunk(" >= "),
  " < ": new StringChunk(" < "),
  " <= ": new StringChunk(" <= "),
  " in ": new StringChunk(" in "),
  " not in ": new StringChunk(" not in "),
  ") and (": new StringChunk(") and ("),
  ") or (": new StringChunk(") or ("),
  "not (": new StringChunk("not ("),
  "with ": new StringChunk("with "),
  "select ": new StringChunk("select "),
  "(select ": new StringChunk("(select "),
  "values ": new StringChunk("values "),
  " from ": new StringChunk(" from "),
  ".* from ": new StringChunk(".* from "),
  " as ": new StringChunk(" as "),
  ") as ": new StringChunk(") as "),
  " inner join ": new StringChunk(" inner join "),
  " cross join ": new StringChunk(" cross join "),
  " on ": new StringChunk(" on "),
  " where ": new StringChunk(" where "),
  " order by ": new StringChunk(" order by "),
  " asc": new StringChunk(" asc"),
  " desc": new StringChunk(" desc"),
  " limit ": new StringChunk(" limit "),
  " limit 1": new StringChunk(" limit 1"),
  " offset ": new StringChunk(" offset "),
  "top(1) ": new StringChunk("top(1) "),
  "exists (select * from ": new StringChunk("exists (select * from "),
  "not exists (select * from ": new StringChunk("not exists (select * from "),
  "select count(*) as ": new StringChunk("select count(*) as "),
  "(select count(*) from ": new StringChunk("(select count(*) from "),
  "min(": new StringChunk("min("),
  "max(": new StringChunk("max("),
  "count(": new StringChunk("count("),
  "avg(": new StringChunk("avg("),
  "first(": new StringChunk("first(")
};

// quick-start/node_modules/drizzle-orm/subquery.js
var Subquery = class {
  static [entityKind] = "Subquery";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  get [TableName]() {
    return this._.alias;
  }
  /** @internal */
  get [TableSchema]() {
  }
  /** @internal */
  get [OriginalName]() {
    return this._.alias;
  }
  /** @internal */
  get [IsAlias]() {
    return !1;
  }
  /** @internal */
  get [TableColumns]() {
    return this._.selectedFields;
  }
  constructor(sql2, fields, alias, isWith = !1) {
    this._ = {
      brand: "Subquery",
      sql: sql2,
      selectedFields: fields,
      alias,
      isWith
    };
  }
}, WithSubquery = class extends Subquery {
  static [entityKind] = "WithSubquery";
};

// quick-start/node_modules/drizzle-orm/tracing.js
var hasTelemetry = !1, tracer = { startActiveSpan(name, fn) {
  return fn();
} };

// quick-start/node_modules/drizzle-orm/view-common.js
var ViewBaseConfig = /* @__PURE__ */ Symbol.for("drizzle:ViewBaseConfig");

// quick-start/node_modules/drizzle-orm/view.js
var IsDrizzleView = /* @__PURE__ */ Symbol.for("drizzle:IsDrizzleView"), View = class {
  static [entityKind] = "View";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  [ViewBaseConfig];
  /** @internal */
  [IsDrizzleView] = !0;
  /** @internal */
  get [TableName]() {
    return this[ViewBaseConfig].name;
  }
  /** @internal */
  get [TableSchema]() {
    return this[ViewBaseConfig].schema;
  }
  /** @internal */
  get [IsAlias]() {
    return this[ViewBaseConfig].isAlias;
  }
  /** @internal */
  get [OriginalName]() {
    return this[ViewBaseConfig].originalName;
  }
  /** @internal */
  get [TableColumns]() {
    return this[ViewBaseConfig].selectedFields;
  }
  constructor({ name, schema, selectedFields, query }) {
    this[ViewBaseConfig] = {
      name,
      originalName: name,
      schema,
      selectedFields,
      query,
      isExisting: !query,
      isAlias: !1
    };
  }
};

// quick-start/node_modules/drizzle-orm/sql/sql.js
var FakePrimitiveParam = class {
  static [entityKind] = "FakePrimitiveParam";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
};
function isSQLWrapper(value) {
  return value != null && typeof value.getSQL == "function";
}
var SQL = class SQL2 {
  queryChunks;
  static [entityKind] = "SQL";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  decoder = noopDecoder;
  /** @internal */
  shouldInlineParams = !1;
  constructor(queryChunks) {
    this.queryChunks = queryChunks;
  }
  append(query) {
    return this.queryChunks.push(...query.queryChunks), this;
  }
  toQuery(config) {
    return hasTelemetry ? tracer.startActiveSpan("drizzle.buildSQL", (span) => {
      let query = this.buildQueryFromSourceParams(this.queryChunks, config);
      return span?.setAttributes({
        "drizzle.query.text": query.sql,
        "drizzle.query.params": JSON.stringify(query.params)
      }), query;
    }) : this.buildQueryFromSourceParams(this.queryChunks, config);
  }
  buildQueryFromSourceParams(chunks, _config) {
    let out = { sql: "" }, params = [], bounds = _config.tagged ? [] : void 0;
    this.collectSQL(chunks, _config, _config.paramStartIndex || { value: 0 }, _config.inlineParams || this.shouldInlineParams, out, params, bounds);
    let query = out.sql;
    if (bounds === void 0) return {
      sql: query,
      params
    };
    let segments = new Array(bounds.length);
    for (let i = 0; i < bounds.length; ++i) segments[i] = query.slice(bounds[i], i + 1 < bounds.length ? bounds[i + 1] : query.length);
    return {
      sql: query,
      params,
      _sql: Object.assign(segments, { raw: segments })
    };
  }
  collectSQL(chunks, config, paramStartIndex, inlineParams, out, params, bounds) {
    let { escapeName, escapeParam, codecs, invokeSource } = config;
    for (let i = 0; i < chunks.length; ++i) {
      bounds !== void 0 && bounds.push(out.sql.length);
      let chunk = chunks[i], kind = chunkKindOf(chunk);
      if (isChunk(chunk, kind, chunkKinds.string)) {
        out.sql += chunk.value ?? "";
        continue;
      }
      if (isChunk(chunk, kind, chunkKinds.sql)) {
        this.collectSQL(chunk.queryChunks, config, paramStartIndex, inlineParams || chunk.shouldInlineParams, out, params, void 0);
        continue;
      }
      if (isChunk(chunk, kind, chunkKinds.name)) {
        out.sql += escapeName(chunk.value);
        continue;
      }
      if (chunk !== void 0) {
        if (isChunk(chunk, kind, chunkKinds.column)) {
          let columnName = chunk.name;
          if (invokeSource === "indexes") {
            out.sql += escapeName(columnName);
            continue;
          }
          let schemaName = invokeSource === "mssql-check" ? void 0 : chunk.table[Table.Symbol.Schema];
          out.sql += chunk.isAlias ? escapeName(chunk.name) : chunk.table[IsAlias] || schemaName === void 0 ? escapeName(chunk.table[Table.Symbol.Name]) + "." + escapeName(columnName) : escapeName(schemaName) + "." + escapeName(chunk.table[Table.Symbol.Name]) + "." + escapeName(columnName);
          continue;
        }
        if (isChunk(chunk, kind, chunkKinds.param)) {
          let paramValue = chunk.value, valueKind = chunkKindOf(paramValue);
          if (isChunk(paramValue, valueKind, chunkKinds.sql)) {
            let nested = paramValue;
            this.collectSQL(nested.queryChunks, config, paramStartIndex, inlineParams || nested.shouldInlineParams, out, params, void 0);
            continue;
          }
          let encoder = chunk.encoder, paramCodecs = codecs && chunkKindOf(encoder) === chunkKinds.column ? codecs.codecsOf(encoder) : void 0;
          if (valueKind === chunkKinds.placeholder) {
            let escaped = escapeParam(paramStartIndex.value++, chunk), normalize = paramCodecs?.normalizeParam, cast = paramCodecs?.castParam;
            chunk.codec = normalize ? (value) => normalize(value, encoder.dimensions) : void 0, out.sql += cast ? cast(escaped, encoder, encoder.dimensions) : escaped, params.push(chunk);
            continue;
          }
          this.collectBoundValue(paramValue, encoder, paramCodecs, config, paramStartIndex, inlineParams, out, params);
          continue;
        }
        if (isChunk(chunk, kind, chunkKinds.placeholder)) {
          out.sql += escapeParam(paramStartIndex.value++, chunk), params.push(chunk);
          continue;
        }
        if (isChunk(chunk, kind, chunkKinds.table)) {
          let schemaName = chunk[Table.Symbol.Schema], tableName = chunk[Table.Symbol.Name];
          if (invokeSource === "mssql-view-with-schemabinding") {
            out.sql += escapeName(schemaName === void 0 ? "dbo" : schemaName) + "." + escapeName(tableName);
            continue;
          }
          out.sql += schemaName === void 0 || chunk[IsAlias] ? escapeName(tableName) : escapeName(schemaName) + "." + escapeName(tableName);
          continue;
        }
        if (isChunk(chunk, kind, chunkKinds.view)) {
          let schemaName = chunk[ViewBaseConfig].schema, viewName = chunk[ViewBaseConfig].name;
          out.sql += schemaName === void 0 || chunk[ViewBaseConfig].isAlias ? escapeName(viewName) : escapeName(schemaName) + "." + escapeName(viewName);
          continue;
        }
        if (isChunk(chunk, kind, chunkKinds.aliased) && chunk.fieldAlias !== void 0) {
          out.sql += (chunk.origin !== void 0 ? escapeName(chunk.origin) + "." : "") + escapeName(chunk.fieldAlias);
          continue;
        }
        if (isChunk(chunk, kind, chunkKinds.valueRows)) {
          let { cells, encoders } = chunk, width = encoders.length, paramCodecs = new Array(width);
          for (let j = 0; j < width; ++j) {
            let encoder = encoders[j];
            paramCodecs[j] = codecs && chunkKindOf(encoder) === chunkKinds.column ? codecs.codecsOf(encoder) : void 0;
          }
          out.sql += "(";
          for (let j = 0, column = 0; j < cells.length; ++j, ++column) {
            column === width ? (column = 0, out.sql += "), (") : column > 0 && (out.sql += ", ");
            let cell = cells[j], cellKind = chunkKindOf(cell);
            if (cellKind === chunkKinds.other) {
              this.collectBoundValue(cell, encoders[column], paramCodecs[column], config, paramStartIndex, inlineParams, out, params);
              continue;
            }
            if (isChunk(cell, cellKind, chunkKinds.string)) {
              out.sql += cell.value ?? "";
              continue;
            }
            this.collectSQL([cellKind === chunkKinds.sql ? cell : new Param(cell, encoders[column])], config, paramStartIndex, inlineParams, out, params, void 0);
          }
          out.sql += ")";
          continue;
        }
        if (isChunk(chunk, kind, chunkKinds.subquery)) {
          if (chunk._.isWith) {
            out.sql += escapeName(chunk._.alias);
            continue;
          }
          let nested = chunk._.sql;
          out.sql += "(", this.collectSQL(nested.queryChunks, config, paramStartIndex, inlineParams || nested.shouldInlineParams, out, params, void 0), out.sql += ") " + escapeName(chunk._.alias);
          continue;
        }
        if (typeof chunk == "function" && "enumName" in chunk) {
          if ("schema" in chunk && chunk.schema) {
            out.sql += escapeName(chunk.schema) + "." + escapeName(chunk.enumName);
            continue;
          }
          out.sql += escapeName(chunk.enumName);
          continue;
        }
        if (isSQLWrapper(chunk)) {
          let nested = chunk.getSQL(), nestedInlineParams = inlineParams || nested.shouldInlineParams;
          if (chunk.shouldOmitSQLParens?.()) {
            this.collectSQL(nested.queryChunks, config, paramStartIndex, nestedInlineParams, out, params, void 0);
            continue;
          }
          out.sql += "(", this.collectSQL(nested.queryChunks, config, paramStartIndex, nestedInlineParams, out, params, void 0), out.sql += ")";
          continue;
        }
        if (Array.isArray(chunk)) {
          out.sql += "(";
          let element = [void 0];
          for (let j = 0; j < chunk.length; ++j)
            j > 0 && (out.sql += ", "), element[0] = chunk[j], this.collectSQL(element, config, paramStartIndex, inlineParams, out, params, void 0);
          out.sql += ")";
          continue;
        }
        if (inlineParams) {
          out.sql += this.mapInlineParam(chunk, config);
          continue;
        }
        out.sql += escapeParam(paramStartIndex.value++, chunk), params.push(chunk);
      }
    }
  }
  collectBoundValue(value, encoder, paramCodecs, config, paramStartIndex, inlineParams, out, params) {
    let mappedValue = value;
    if (value !== null) {
      if (encoder.mapToDriverValue.isNoop || (mappedValue = encoder.mapToDriverValue(value)), chunkKindOf(mappedValue) === chunkKinds.sql) {
        let nested = mappedValue;
        this.collectSQL(nested.queryChunks, config, paramStartIndex, inlineParams || nested.shouldInlineParams, out, params, void 0);
        return;
      }
      let normalize = paramCodecs?.normalizeParam;
      !inlineParams && normalize && (mappedValue = normalize(mappedValue, encoder.dimensions));
    }
    if (inlineParams) {
      out.sql += this.mapInlineParam(mappedValue, config);
      return;
    }
    let { escapeParam } = config, escaped = escapeParam(paramStartIndex.value++, mappedValue), cast = paramCodecs?.castParam;
    out.sql += cast ? cast(escaped, encoder, encoder.dimensions) : escaped, params.push(mappedValue);
  }
  mapInlineParam(chunk, { escapeString }) {
    if (chunk === null) return "null";
    if (typeof chunk == "number" || typeof chunk == "boolean" || typeof chunk == "bigint") return chunk.toString();
    if (typeof chunk == "string") return escapeString(chunk);
    if (typeof chunk == "object") {
      let mappedValueAsString = chunk.toString();
      return escapeString(mappedValueAsString === "[object Object]" ? JSON.stringify(chunk) : mappedValueAsString);
    }
    throw new Error("Unexpected param value: " + chunk);
  }
  getSQL() {
    return this;
  }
  as(alias) {
    return alias === void 0 ? this : new SQL2.Aliased(this, alias);
  }
  mapWith(decoder) {
    return this.decoder = typeof decoder == "function" ? { mapFromDriverValue: decoder } : decoder, this;
  }
  nullable() {
    return this;
  }
  inlineParams() {
    return this.shouldInlineParams = !0, this;
  }
  /**
  * This method is used to conditionally include a part of the query.
  *
  * @param condition - Condition to check
  * @returns itself if the condition is `true`, otherwise `undefined`
  */
  if(condition) {
    return condition ? this : void 0;
  }
}, chunkKinds = {
  other: 0,
  string: 1,
  sql: 2,
  name: 3,
  column: 4,
  param: 5,
  placeholder: 6,
  table: 7,
  view: 8,
  aliased: 9,
  subquery: 10,
  valueRows: 11
}, chunkKindByConstructor = /* @__PURE__ */ new WeakMap(), chunkKindKey = /* @__PURE__ */ Symbol("drizzle:chunkKind");
function resolveChunkKind(ctor, kinds) {
  let kind = kinds.has(StringChunk[entityKind]) ? chunkKinds.string : kinds.has(SQL[entityKind]) ? chunkKinds.sql : kinds.has(Name[entityKind]) ? chunkKinds.name : kinds.has(Column[entityKind]) ? chunkKinds.column : kinds.has(Param[entityKind]) ? chunkKinds.param : kinds.has(Placeholder[entityKind]) ? chunkKinds.placeholder : kinds.has(Table[entityKind]) ? chunkKinds.table : kinds.has(View[entityKind]) ? chunkKinds.view : kinds.has(SQL.Aliased[entityKind]) ? chunkKinds.aliased : kinds.has(Subquery[entityKind]) ? chunkKinds.subquery : kinds.has(ValueRows[entityKind]) ? chunkKinds.valueRows : chunkKinds.other;
  return chunkKindByConstructor.set(ctor, kind), kind !== chunkKinds.other && Object.defineProperty(ctor.prototype, chunkKindKey, { value: kind }), kind;
}
function chunkKindOf(chunk) {
  if (chunk === null || typeof chunk != "object") return chunkKinds.other;
  let cached = chunk[chunkKindKey];
  if (cached !== void 0) return cached;
  let ctor = Object.getPrototypeOf(chunk)?.constructor;
  return typeof ctor != "function" ? chunkKinds.other : chunkKindByConstructor.get(ctor) ?? resolveChunkKind(ctor, entityKindsOf(chunk));
}
function isChunk(_chunk, kind, expected) {
  return kind === expected;
}
var Name = class {
  value;
  static [entityKind] = "Name";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  brand;
  constructor(value) {
    this.value = value;
  }
  getSQL() {
    return new SQL([this]);
  }
};
function isDriverValueEncoder(value) {
  return typeof value == "object" && value !== null && "mapToDriverValue" in value && typeof value.mapToDriverValue == "function";
}
var noopDecoder = { mapFromDriverValue: (value) => value };
noopDecoder.mapFromDriverValue.isNoop = !0;
var noopEncoder = { mapToDriverValue: (value) => value };
noopEncoder.mapToDriverValue.isNoop = !0;
var noopMapper = {
  ...noopDecoder,
  ...noopEncoder
}, Param = class {
  value;
  encoder;
  codec;
  static [entityKind] = "Param";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  brand;
  /**
  * @param value - Parameter value
  * @param encoder - Encoder to convert the value to a driver parameter
  */
  constructor(value, encoder = noopEncoder, codec) {
    this.value = value, this.encoder = encoder, this.codec = codec;
  }
  getSQL() {
    return new SQL([this]);
  }
}, ValueRows = class {
  cells;
  encoders;
  static [entityKind] = "ValueRows";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(cells, encoders) {
    this.cells = cells, this.encoders = encoders;
  }
  getSQL() {
    let { cells, encoders } = this, width = encoders.length, chunks = [];
    for (let i = 0; i < cells.length; ++i) {
      let column = i % width;
      chunks.push(column === 0 ? i === 0 ? commonStringChunks["("] : commonStringChunks["), ("] : commonStringChunks[", "]);
      let cell = cells[i], kind = chunkKindOf(cell);
      chunks.push(kind === chunkKinds.sql || kind === chunkKinds.string ? cell : new Param(cell, encoders[column]));
    }
    return chunks.push(commonStringChunks[")"]), new SQL(chunks);
  }
  shouldOmitSQLParens() {
    return !0;
  }
};
function sql(strings, ...params) {
  let queryChunks = [];
  strings[0] && queryChunks.push(new StringChunk(strings[0]));
  for (let paramIdx = 0; paramIdx < params.length; ++paramIdx) {
    let param = params[paramIdx];
    param !== void 0 && queryChunks.push(param);
    let string = strings[paramIdx + 1];
    string && queryChunks.push(new StringChunk(string));
  }
  return new SQL(queryChunks);
}
(function(_sql) {
  function empty() {
    return new SQL([]);
  }
  _sql.empty = empty;
  function fromList(list) {
    return new SQL(list);
  }
  _sql.fromList = fromList;
  function raw(str) {
    return new SQL([new StringChunk(str)]);
  }
  _sql.raw = raw;
  function join(chunks, separator) {
    let { length } = chunks;
    if (separator === void 0 || length === 0) return new SQL(chunks.slice());
    let result = new Array(length * 2 - 1);
    for (let i = 0, writeIdx = 0; i < length; ++i)
      result[writeIdx++] = chunks[i], i < length - 1 && (result[writeIdx++] = separator);
    return new SQL(result);
  }
  _sql.join = join;
  function identifier(value) {
    return new Name(value);
  }
  _sql.identifier = identifier;
  function placeholder(name) {
    return new Placeholder(name);
  }
  _sql.placeholder = placeholder;
  function param(value, encoder) {
    return new Param(value, encoder);
  }
  _sql.param = param;
  function comment(input) {
    let encoded = sqlCommenter(input);
    if (encoded.length)
      return sql.raw(encoded);
  }
  _sql.comment = comment;
})(sql || (sql = {}));
function sqlCommenter(input) {
  let encoded = sqlCommenter.encodeInput(input);
  return encoded.length ? `/*${encoded}*/` : "";
}
(function(_sqlCommenter) {
  function merge(input1, input2) {
    let encoded;
    if (typeof input1 == "object" && typeof input2 == "object") encoded = encodeInput({
      ...input1,
      ...input2
    });
    else if (input1 && input2) encoded = [encodeInput(input1), encodeInput(input2)].filter((i) => i.length).join(",");
    else if (input2) encoded = encodeInput(input2);
    else if (input1) encoded = encodeInput(input1);
    else return "";
    return encoded.length ? `/*${encoded}*/` : "";
  }
  _sqlCommenter.merge = merge;
  function encodeInput(input) {
    if (typeof input == "string")
      return input.length ? sanitizeStringInput(input) : input;
    let parts = [];
    for (let [key, value] of Object.entries(input)) {
      if (value == null || value === "") continue;
      let encodedKey = sanitizeObjectElement(key), encodedValue = sanitizeObjectElement(String(value));
      parts.push(`${encodedKey}='${encodedValue}'`);
    }
    return parts.length ? parts.sort().join(",") : "";
  }
  _sqlCommenter.encodeInput = encodeInput;
  function sanitizeObjectElement(key) {
    return encodeURIComponent(key).replace(/'/g, "\\'");
  }
  _sqlCommenter.sanitizeObjectElement = sanitizeObjectElement;
  function sanitizeStringInput(input) {
    return input.replace(/\/\*/g, "/ *").replace(/\*\//g, "* /");
  }
  _sqlCommenter.sanitizeStringInput = sanitizeStringInput;
})(sqlCommenter || (sqlCommenter = {}));
(function(_SQL) {
  class Aliased {
    sql;
    fieldAlias;
    static [entityKind] = "SQL.Aliased";
    static [Symbol.hasInstance](value) {
      return is(value, this);
    }
    /** @internal */
    isSelectionField = !1;
    /** @internal */
    origin;
    constructor(sql2, fieldAlias) {
      this.sql = sql2, this.fieldAlias = fieldAlias;
    }
    getSQL() {
      return this.sql;
    }
    /** @internal */
    clone() {
      return new Aliased(this.sql, this.fieldAlias);
    }
  }
  _SQL.Aliased = Aliased;
})(SQL || (SQL = {}));
var Placeholder = class {
  name;
  static [entityKind] = "Placeholder";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(name) {
    this.name = name;
  }
  /**
  * @deprecated Field hidden to prevent bleeding into autocomplete
  */
  getSQL() {
    return new SQL([this]);
  }
};
function unqualifyColumns(query) {
  let source = query.queryChunks, chunks;
  for (let i = 0; i < source.length; ++i) {
    let chunk = source[i];
    is(chunk, Column) && ((chunks ??= [...source])[i] = sql.identifier(chunk.name));
  }
  if (!chunks) return query;
  let copy = new SQL(chunks);
  return copy.decoder = query.decoder, copy.shouldInlineParams = query.shouldInlineParams, copy;
}
function fillPlaceholders(params, values) {
  let filled = new Array(params.length);
  for (let i = 0; i < params.length; ++i) {
    let p = params[i];
    if (is(p, Placeholder)) {
      let { name } = p;
      if (!(name in values)) throw new Error(`No value for placeholder "${name}" was provided`);
      filled[i] = values[name];
      continue;
    }
    if (is(p, Param) && is(p.value, Placeholder)) {
      let { name } = p.value;
      if (!(name in values)) throw new Error(`No value for placeholder "${name}" was provided`);
      let value = values[name];
      if (value === null) {
        filled[i] = value;
        continue;
      }
      let mapped = p.encoder.mapToDriverValue.isNoop ? value : p.encoder.mapToDriverValue(value);
      filled[i] = p.codec ? p.codec(mapped) : mapped;
      continue;
    }
    filled[i] = p;
  }
  return filled;
}
Column.prototype.getSQL = function() {
  return new SQL([this]);
};
StringChunk.prototype.getSQL = function() {
  return new SQL([this]);
};
Subquery.prototype.getSQL = function() {
  return new SQL([this]);
};
function defineQualifier(prototype, build) {
  Object.defineProperty(prototype, Qualifier, {
    get() {
      let value = build(this);
      return Object.defineProperty(this, Qualifier, {
        value,
        enumerable: !1,
        configurable: !0,
        writable: !0
      }), value;
    },
    configurable: !0
  });
}
function qualifiedName(schema, name) {
  return new SQL(schema === void 0 ? [new Name(name)] : [
    new Name(schema),
    commonStringChunks["."],
    new Name(name)
  ]);
}
defineQualifier(Table.prototype, (table) => qualifiedName(table[TableSchema], table[TableName]));
defineQualifier(View.prototype, (view) => qualifiedName(view[ViewBaseConfig].schema, view[ViewBaseConfig].name));
defineQualifier(Subquery.prototype, (subquery) => new Name(subquery._.alias));

// quick-start/node_modules/drizzle-orm/utils.js
function resolveNullableObjectPaths(columns, joinsNotNullableMap) {
  if (!joinsNotNullableMap) return;
  let tableOf = /* @__PURE__ */ new Map(), order = [], seen = /* @__PURE__ */ new Set();
  for (let { path, field, fieldType } of columns) {
    if (path.length < 2) continue;
    let key = path[0];
    if (seen.has(key) || (seen.add(key), order.push(key)), fieldType !== "Column") continue;
    let tableName = getTableName(field.table), current = tableOf.get(key);
    current === void 0 ? tableOf.set(key, tableName) : current !== !1 && current !== tableName && tableOf.set(key, !1);
  }
  let result = [];
  for (let key of order) {
    let table = tableOf.get(key);
    typeof table == "string" && !joinsNotNullableMap[table] && result.push(key);
  }
  return result;
}
function nullablePathTargets(columns, nullableObjectPaths) {
  let targets = new Array(nullableObjectPaths.length);
  for (let i = 0; i < nullableObjectPaths.length; ++i) {
    let key = nullableObjectPaths[i], leaves = [];
    for (let j = 0; j < columns.length; ++j) {
      let cp = columns[j].path;
      cp.length > 1 && cp[0] === key && leaves.push(j);
    }
    targets[i] = {
      key,
      leaves
    };
  }
  return targets;
}
var FnConstructor = Object.getPrototypeOf(() => null).constructor;
function makeJitQueryMapperInner(columns, nullableObjectPaths) {
  let preFn = [], fn = [];
  fn.push(`const [ ${columns.map((_, i) => `c${i}`).join(", ")} ] = rows[i];`);
  let descendantIds = {}, nullableKeys = new Set(nullableObjectPaths ?? []), decodes = new Array(columns.length);
  for (let idx = 0; idx < columns.length; ++idx) {
    let { field, fieldType, path, codec, arrayDimensions } = columns[idx], decoder, decoderStr, decoderFieldDestructure;
    switch (fieldType) {
      case "Column":
        decoder = field, decoderFieldDestructure = `field: decoder${idx}`;
        break;
      case "SQL":
        decoder = field.decoder, decoderFieldDestructure = `field: { decoder: decoder${idx} }`;
        break;
      case "Subquery":
        decoder = field._.sql.decoder, decoderFieldDestructure = `field: { _: { sql: { decoder: decoder${idx} } } }`;
        break;
      default:
        decoder = field.sql.decoder, decoderFieldDestructure = `field: { sql: { decoder: decoder${idx} } }`;
    }
    decoderStr = `decoder${idx}.mapFromDriverValue`, decoder.mapFromDriverValue.isNoop && (decoderStr = ""), decoderStr ? preFn.push(`const { ${decoderFieldDestructure}${codec ? `, codec: codec${idx}` : ""} } = columns[${idx}];`) : codec && preFn.push(`const { codec: codec${idx} } = columns[${idx}];`);
    let colStr = `c${idx}`, decodedValue = colStr;
    codec && (decodedValue = `codec${idx}(${decodedValue}, ${arrayDimensions})`), decoderStr && (decodedValue = `${decoderStr}(${decodedValue})`), decodes[idx] = colStr === decodedValue ? `${colStr}` : `${colStr} === null ? ${colStr} : ${decodedValue}`, path.length > 1 && (descendantIds[path[0]] ??= []).push(colStr);
  }
  fn.push("mapped[i] = {");
  let currentObjectPath = [];
  for (let idx = 0; idx < columns.length; ++idx) {
    let { path } = columns[idx], jsonPath = path.map((e) => JSON.stringify(e)), decodedValue = decodes[idx], objectPath = path.slice(0, -1), commonLen = 0;
    for (; commonLen < currentObjectPath.length && commonLen < objectPath.length && currentObjectPath[commonLen] === objectPath[commonLen]; ) commonLen++;
    for (let d = currentObjectPath.length - 1; d >= commonLen; --d) fn.push(`${"	".repeat(d + 1)}},`);
    for (let d = commonLen; d < objectPath.length; ++d) {
      let nullable = d === 0 && nullableKeys.has(path[0]);
      fn.push(`${"	".repeat(d + 1)}${jsonPath[d]}: ${nullable ? `${descendantIds[path[0]].map((c) => `${c} === null`).join(" && ")} ? null : {` : "{"}`);
    }
    currentObjectPath = objectPath, fn.push(`${"	".repeat(path.length)}${jsonPath[path.length - 1]}: ${decodedValue},`);
  }
  for (let d = currentObjectPath.length - 1; d >= 0; --d) fn.push(`${"	".repeat(d + 1)}},`);
  return fn.push("};"), `${preFn.length ? `${preFn.join(`
	`)}
	` : ""}for (let i = 0; i < length; ++i) {
		${fn.join(`
		`)}
	}`;
}
function makeJitQueryMapper(columns, nullableObjectPaths) {
  let internals = `	"use strict";
	const { columns } = this;
	const { length } = rows;
	const mapped = new Array(length);
	${makeJitQueryMapperInner(columns, nullableObjectPaths)}
	return mapped;
	//# sourceURL=drizzle:jit-query-mapper`;
  return Object.assign(new FnConstructor("rows", internals).bind({ columns }), { body: `function jitQueryMapper (rows) {
${internals}
}` });
}
function jitCompatCheck(isEnabled) {
  if (!isEnabled) return !1;
  try {
    let res = new FnConstructor("input", '"use strict"; return input;')(!0);
    return res !== !0 && (console.warn(`Unable to use jit mappers due to incompatibility: corrupted jit function output.
Falling back to premade mappers.
Error details:`), console.error(`Expected to receive \`true\`, got: ${res}`)), !0;
  } catch (e) {
    return console.warn(`Unable to use jit mappers due to incompatibility.
Falling back to premade mappers.
Error details:`), console.error(e), !1;
  }
}
function makeDefaultQueryMapper(columns, nullableObjectPaths) {
  let interpretedData = new Array(columns.length);
  for (let i = 0; i < columns.length; ++i) {
    let { field, fieldType, codec, arrayDimensions } = columns[i], decoderSrc;
    switch (fieldType) {
      case "Column":
        decoderSrc = field;
        break;
      case "SQL":
        decoderSrc = field.decoder;
        break;
      case "Subquery":
        decoderSrc = field._.sql.decoder;
        break;
      default:
        decoderSrc = field.sql.decoder;
    }
    let decoder;
    decoderSrc.mapFromDriverValue.isNoop ? decoder = codec ? (v) => codec(v, arrayDimensions) : void 0 : decoder = codec ? (v) => decoderSrc.mapFromDriverValue(codec(v, arrayDimensions)) : (v) => decoderSrc.mapFromDriverValue(v), interpretedData[i] = decoder;
  }
  let targets = nullableObjectPaths?.length ? nullablePathTargets(columns, nullableObjectPaths) : void 0;
  return ((rows) => {
    let { length: rowLength } = rows, output = new Array(rowLength);
    for (let j = 0; j < rowLength; ++j) {
      let row = rows[j], result = {};
      for (let i = 0; i < columns.length; ++i) {
        let { path } = columns[i], node = result;
        for (let p = 0; p < path.length; ++p) {
          let pathChunk = path[p];
          if (p < path.length - 1)
            pathChunk in node || (node[pathChunk] = {}), node = node[pathChunk];
          else {
            let decoder = interpretedData[i], rawValue = row[i];
            node[pathChunk] = rawValue === null ? null : decoder ? decoder(rawValue) : rawValue;
          }
        }
      }
      if (targets) for (let i = 0; i < targets.length; ++i) {
        let { key, leaves } = targets[i], allNull = !0;
        for (let j2 = 0; j2 < leaves.length; ++j2) if (row[leaves[j2]] !== null) {
          allNull = !1;
          break;
        }
        allNull && (result[key] = null);
      }
      output[j] = result;
    }
    return output;
  });
}
function orderSelectedFields(fields, pathPrefix, codecs, result = []) {
  let entries = Object.entries(fields);
  for (let i = 0; i < entries.length; ++i) {
    let [name, field] = entries[i];
    if (typeof name != "string") return result;
    let newPath = pathPrefix ? [...pathPrefix, name] : [name];
    if (is(field, Column)) result.push({
      path: newPath,
      field,
      fieldType: "Column",
      codec: codecs?.get(field, "normalize"),
      arrayDimensions: field.dimensions,
      column: field
    });
    else if (is(field, SQL)) {
      let col = getColumnFromDecoder(field);
      result.push(col ? {
        path: newPath,
        field,
        fieldType: "SQL",
        codec: codecs?.get(col, "normalize"),
        arrayDimensions: col.dimensions,
        column: col
      } : {
        path: newPath,
        field,
        fieldType: "SQL"
      });
    } else if (is(field, SQL.Aliased)) {
      let col = getColumnFromDecoder(field);
      result.push(col ? {
        path: newPath,
        field,
        fieldType: "SQL.Aliased",
        codec: codecs?.get(col, "normalize"),
        arrayDimensions: col.dimensions,
        column: col
      } : {
        path: newPath,
        field,
        fieldType: "SQL.Aliased"
      });
    } else if (is(field, Subquery)) {
      let column, entry = Object.values(field._.selectedFields)[0], fieldDecoder;
      is(entry, Column) ? (column = entry, fieldDecoder = entry) : is(entry, SQL) ? (column = getColumnFromDecoder(entry), fieldDecoder = entry.decoder) : (column = getColumnFromDecoder(entry), fieldDecoder = entry.sql.decoder), fieldDecoder && (field._.sql.decoder = fieldDecoder), result.push(column ? {
        path: newPath,
        field,
        fieldType: "Subquery",
        codec: codecs?.get(column, "normalize"),
        arrayDimensions: column.dimensions,
        column
      } : {
        path: newPath,
        field,
        fieldType: "Subquery"
      });
    } else is(field, Table) ? orderSelectedFields(field[Table.Symbol.Columns], newPath, codecs, result) : orderSelectedFields(field, newPath, codecs, result);
  }
  return result;
}
function getColumnFromDecoder(source) {
  let { decoder } = source.getSQL();
  return isChunk(decoder, chunkKindOf(decoder), chunkKinds.column) ? decoder : void 0;
}
function haveSameKeys(left, right) {
  let leftKeys = Object.keys(left), rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return !1;
  for (let [index, key] of leftKeys.entries()) if (key !== rightKeys[index]) return !1;
  return !0;
}
function mapUpdateSet(table, values) {
  let entries = Object.entries(values).filter(([, value]) => value !== void 0);
  if (entries.length === 0) throw new Error("No values to set");
  let mapped = new Array(entries.length);
  for (let i = 0; i < entries.length; ++i) {
    let [key, value] = entries[i], kind = chunkKindOf(value);
    isChunk(value, kind, chunkKinds.sql) || isChunk(value, kind, chunkKinds.column) ? mapped[i] = [key, value] : mapped[i] = [key, new Param(value, table[Table.Symbol.Columns][key])];
  }
  return Object.fromEntries(mapped);
}
function applyMixins(baseClass, extendedClasses) {
  for (let extendedClass of extendedClasses) for (let name of Object.getOwnPropertyNames(extendedClass.prototype))
    name !== "constructor" && Object.defineProperty(baseClass.prototype, name, Object.getOwnPropertyDescriptor(extendedClass.prototype, name) || /* @__PURE__ */ Object.create(null));
}
function getTableColumns(table) {
  return table[Table.Symbol.Columns];
}
function getTableLikeName(table) {
  let kind = chunkKindOf(table);
  return isChunk(table, kind, chunkKinds.subquery) ? table._.alias : isChunk(table, kind, chunkKinds.view) ? table[ViewBaseConfig].name : isChunk(table, kind, chunkKinds.sql) ? void 0 : table[Table.Symbol.IsAlias] ? table[Table.Symbol.Name] : table[Table.Symbol.BaseName];
}
function getColumnNameAndConfig(a, b) {
  return {
    name: typeof a == "string" && a.length > 0 ? a : "",
    config: typeof a == "object" ? a : b
  };
}
var textEncoder, getTextEncoder = () => textEncoder !== void 0 ? textEncoder : textEncoder = typeof TextEncoder == "function" ? new TextEncoder() : null;
function encodeUtf8IntoJs(value, dest, offset) {
  let pos = offset;
  for (let i = 0; i < value.length; ++i) {
    let code = value.charCodeAt(i);
    if (code < 128) {
      dest[pos++] = code;
      continue;
    }
    if (code < 2048) {
      dest[pos++] = 192 | code >> 6, dest[pos++] = 128 | code & 63;
      continue;
    }
    if (code >= 55296 && code <= 57343) {
      let next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (code <= 56319 && next >= 56320 && next <= 57343) {
        code = 65536 + (code - 55296 << 10) + (next - 56320), ++i, dest[pos++] = 240 | code >> 18, dest[pos++] = 128 | code >> 12 & 63, dest[pos++] = 128 | code >> 6 & 63, dest[pos++] = 128 | code & 63;
        continue;
      }
      code = 65533;
    }
    dest[pos++] = 224 | code >> 12, dest[pos++] = 128 | code >> 6 & 63, dest[pos++] = 128 | code & 63;
  }
  return pos - offset;
}
function encodeUtf8(value) {
  let encoder = getTextEncoder();
  if (encoder) return encoder.encode(value);
  let dest = new Uint8Array(value.length * 3);
  return dest.subarray(0, encodeUtf8IntoJs(value, dest, 0));
}
var textDecoder = typeof TextDecoder == "function" ? new TextDecoder() : null;
function decodeUtf8(bytes) {
  if (textDecoder) return textDecoder.decode(bytes);
  let out = "", units = [], emit = (code) => {
    code > 65535 ? (code -= 65536, units.push(55296 + (code >> 10), 56320 + (code & 1023))) : units.push(code), units.length >= 8192 && (out += String.fromCharCode.apply(null, units), units = []);
  }, codePoint = 0, needed = 0, seen = 0, lower = 128, upper = 191;
  for (let i = 0; i < bytes.length; ++i) {
    let byte = bytes[i];
    if (needed === 0) {
      byte <= 127 ? emit(byte) : byte >= 194 && byte <= 223 ? (needed = 1, codePoint = byte & 31) : byte >= 224 && byte <= 239 ? (byte === 224 && (lower = 160), byte === 237 && (upper = 159), needed = 2, codePoint = byte & 15) : byte >= 240 && byte <= 244 ? (byte === 240 && (lower = 144), byte === 244 && (upper = 143), needed = 3, codePoint = byte & 7) : emit(65533);
      continue;
    }
    if (byte < lower || byte > upper) {
      codePoint = needed = seen = 0, lower = 128, upper = 191, emit(65533), --i;
      continue;
    }
    lower = 128, upper = 191, codePoint = codePoint << 6 | byte & 63, ++seen === needed && (emit(codePoint), codePoint = needed = seen = 0);
  }
  return needed !== 0 && emit(65533), out + String.fromCharCode.apply(null, units);
}
function memoizeEscape(escape, limit = 4096) {
  let cache = /* @__PURE__ */ new Map();
  return (name) => {
    let escaped = cache.get(name);
    return escaped === void 0 && (cache.size >= limit && cache.clear(), escaped = escape(name), cache.set(name, escaped)), escaped;
  };
}

// quick-start/node_modules/drizzle-orm/codecs.js
var noopCodecs = {};
var noCodecs = {
  castInJson: void 0,
  castParam: void 0,
  normalize: void 0,
  normalizeInJson: void 0,
  normalizeParam: void 0
}, arrayToItemTypeCodecNameMap = {
  castInJson: "castInJson",
  castArrayInJson: "castInJson",
  castParam: "castParam",
  castArrayParam: "castParam",
  normalize: "normalize",
  normalizeArray: "normalize",
  normalizeInJson: "normalizeInJson",
  normalizeArrayInJson: "normalizeInJson",
  normalizeParam: "normalizeParam",
  normalizeParamArray: "normalizeParam"
}, CodecsCollection = class {
  resolveTypes;
  codecs;
  static [entityKind] = "CodecsCollection";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(resolveTypes, codecs = noopCodecs) {
    this.resolveTypes = resolveTypes, this.codecs = codecs;
  }
  itemCodecsCache = /* @__PURE__ */ new Map();
  arrayCodecsCache = /* @__PURE__ */ new Map();
  /** @internal */
  codecsOf(column, override) {
    let sqlType = override ?? column.codec;
    if (!sqlType) return noCodecs;
    let isArray = !!column.dimensions, cache = isArray ? this.arrayCodecsCache : this.itemCodecsCache, resolved = cache.get(sqlType);
    if (resolved === void 0) {
      let codec = this.codecs[sqlType];
      resolved = codec ? isArray ? {
        castInJson: codec.castArrayInJson,
        castParam: codec.castArrayParam,
        normalize: codec.normalizeArray,
        normalizeInJson: codec.normalizeArrayInJson,
        normalizeParam: codec.normalizeParamArray
      } : {
        castInJson: codec.castInJson,
        castParam: codec.castParam,
        normalize: codec.normalize,
        normalizeInJson: codec.normalizeInJson,
        normalizeParam: codec.normalizeParam
      } : noCodecs, cache.set(sqlType, resolved);
    }
    return resolved;
  }
  get(column, type, override) {
    return this.codecsOf(column, override)[arrayToItemTypeCodecNameMap[type]];
  }
  apply(column, type, value, override) {
    let codecType = arrayToItemTypeCodecNameMap[type], codec = this.codecsOf(column, override)[codecType];
    return codec ? codecType === "castParam" ? codec(value, column, column.dimensions) : codec(value, column.dimensions) : value;
  }
};
function refineCodecs(source, extension = {}) {
  let keys = (/* @__PURE__ */ new Set([...Object.keys(source), ...Object.keys(extension)])).values(), result = {};
  for (let k of keys) {
    if (!(k in extension)) {
      result[k] = source[k] ? { ...source[k] } : void 0;
      continue;
    }
    if (!(k in source) || extension[k] === void 0) {
      result[k] = extension[k] ? { ...extension[k] } : void 0;
      continue;
    }
    let innerKeys = (/* @__PURE__ */ new Set([...Object.keys(extension[k]), ...Object.keys(source[k] ?? {})])).values();
    result[k] = {};
    for (let ik of innerKeys) result[k][ik] = ik in extension[k] ? extension[k][ik] : source[k]?.[ik];
  }
  return result;
}

// quick-start/node_modules/drizzle-orm/sqlite-core/codecs.js
var SQLITE_ALIAS_TO_TYPE_MAP = {
  int: "integer",
  int2: "integer",
  int8: "integer",
  tinyint: "integer",
  smallint: "integer",
  mediumint: "integer",
  bool: "integer:boolean",
  boolean: "integer:boolean",
  float: "real",
  double: "real",
  "double precision": "real",
  decimal: "numeric",
  character: "text",
  varchar: "text",
  "varying character": "text",
  nchar: "text",
  "native character": "text",
  nvarchar: "text",
  clob: "text",
  json: "text:json"
};
function resolveSQLiteTypeAlias(type) {
  return SQLITE_ALIAS_TO_TYPE_MAP[type] ?? type;
}
var castToText = (name) => sql`cast(${name} as text)`, castToHex = (name) => sql`hex(${name})`, uint8ArrayFromHex = (value) => {
  let bytes = new Uint8Array(value.length >> 1);
  for (let i = 0; i < bytes.length; ++i) bytes[i] = Number.parseInt(value.substring(i * 2, i * 2 + 2), 16);
  return bytes;
}, bufferFromHex = typeof Buffer > "u" ? uint8ArrayFromHex : (value) => Buffer.from(value, "hex"), bufferFromBytes = (value) => Buffer.from(value.buffer, value.byteOffset, value.byteLength);
var bytesFromUtf8 = typeof Buffer > "u" ? (value) => encodeUtf8(value) : (value) => Buffer.from(value);
var integerText = /^-?\d+$/, isStoredText = (value) => typeof value == "string" && !integerText.test(value), dateFromStoredSeconds = (value) => isStoredText(value) ? new Date(value.replaceAll('"', "")) : /* @__PURE__ */ new Date(Number(value) * 1e3), dateFromStoredMilliseconds = (value) => isStoredText(value) ? new Date(value.replaceAll('"', "")) : new Date(Number(value)), booleanFromInteger = (value) => Number(value) === 1, textFromBlob = (value) => typeof value == "string" ? value : value instanceof ArrayBuffer ? decodeUtf8(new Uint8Array(value)) : ArrayBuffer.isView(value) ? decodeUtf8(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) : decodeUtf8(Uint8Array.from(value)), jsonFromBlob = (value) => JSON.parse(textFromBlob(value)), bigintFromBlob = (value) => BigInt(textFromBlob(value));
var genericSQLiteCodecs = {
  integer: { normalizeInJson: Number },
  "integer:boolean": { normalizeInJson: booleanFromInteger },
  "integer:timestamp": { normalizeInJson: dateFromStoredSeconds },
  "integer:timestamp_ms": { normalizeInJson: dateFromStoredMilliseconds },
  "text:json": { normalizeInJson: JSON.parse },
  blob: {
    castInJson: castToHex,
    normalizeInJson: bufferFromHex
  },
  "blob:json": {
    castInJson: castToText,
    normalizeInJson: JSON.parse
  },
  "blob:bigint": {
    castInJson: castToText,
    normalizeInJson: BigInt
  },
  numeric: {
    castInJson: castToText,
    normalizeInJson: String
  },
  "numeric:number": {
    castInJson: castToText,
    normalizeInJson: Number
  },
  "numeric:bigint": {
    castInJson: castToText,
    normalizeInJson: BigInt
  }
}, unionsTypeTable = {
  integer: {
    integer: "integer",
    "integer:boolean": "integer",
    "integer:timestamp": "integer",
    "integer:timestamp_ms": "integer",
    real: "integer",
    text: "integer",
    "text:json": "integer",
    blob: "integer",
    "blob:json": "integer",
    "blob:bigint": "integer",
    numeric: "integer",
    "numeric:number": "integer",
    "numeric:bigint": "integer"
  },
  "integer:boolean": {
    integer: "integer:boolean",
    "integer:boolean": "integer:boolean",
    "integer:timestamp": "integer:boolean",
    "integer:timestamp_ms": "integer:boolean",
    real: "integer:boolean",
    text: "integer:boolean",
    "text:json": "integer:boolean",
    blob: "integer:boolean",
    "blob:json": "integer:boolean",
    "blob:bigint": "integer:boolean",
    numeric: "integer:boolean",
    "numeric:number": "integer:boolean",
    "numeric:bigint": "integer:boolean"
  },
  "integer:timestamp": {
    integer: "integer:timestamp",
    "integer:boolean": "integer:timestamp",
    "integer:timestamp": "integer:timestamp",
    "integer:timestamp_ms": "integer:timestamp",
    real: "integer:timestamp",
    text: "integer:timestamp",
    "text:json": "integer:timestamp",
    blob: "integer:timestamp",
    "blob:json": "integer:timestamp",
    "blob:bigint": "integer:timestamp",
    numeric: "integer:timestamp",
    "numeric:number": "integer:timestamp",
    "numeric:bigint": "integer:timestamp"
  },
  "integer:timestamp_ms": {
    integer: "integer:timestamp_ms",
    "integer:boolean": "integer:timestamp_ms",
    "integer:timestamp": "integer:timestamp_ms",
    "integer:timestamp_ms": "integer:timestamp_ms",
    real: "integer:timestamp_ms",
    text: "integer:timestamp_ms",
    "text:json": "integer:timestamp_ms",
    blob: "integer:timestamp_ms",
    "blob:json": "integer:timestamp_ms",
    "blob:bigint": "integer:timestamp_ms",
    numeric: "integer:timestamp_ms",
    "numeric:number": "integer:timestamp_ms",
    "numeric:bigint": "integer:timestamp_ms"
  },
  real: {
    integer: "real",
    "integer:boolean": "real",
    "integer:timestamp": "real",
    "integer:timestamp_ms": "real",
    real: "real",
    text: "real",
    "text:json": "real",
    blob: "real",
    "blob:json": "real",
    "blob:bigint": "real",
    numeric: "real",
    "numeric:number": "real",
    "numeric:bigint": "real"
  },
  text: {
    integer: "text",
    "integer:boolean": "text",
    "integer:timestamp": "text",
    "integer:timestamp_ms": "text",
    real: "text",
    text: "text",
    "text:json": "text",
    blob: "text",
    "blob:json": "text",
    "blob:bigint": "text",
    numeric: "numeric",
    "numeric:number": "text",
    "numeric:bigint": "text"
  },
  "text:json": {
    integer: "text:json",
    "integer:boolean": "text:json",
    "integer:timestamp": "text:json",
    "integer:timestamp_ms": "text:json",
    real: "text:json",
    text: "text:json",
    "text:json": "text:json",
    blob: "text:json",
    "blob:json": "blob:json",
    "blob:bigint": "text:json",
    numeric: "text:json",
    "numeric:number": "text:json",
    "numeric:bigint": "text:json"
  },
  blob: {
    integer: "blob",
    "integer:boolean": "blob",
    "integer:timestamp": "blob",
    "integer:timestamp_ms": "blob",
    real: "blob",
    text: "blob",
    "text:json": "blob",
    blob: "blob",
    "blob:json": "blob",
    "blob:bigint": "blob",
    numeric: "blob",
    "numeric:number": "blob",
    "numeric:bigint": "blob"
  },
  "blob:json": {
    integer: "blob:json",
    "integer:boolean": "blob:json",
    "integer:timestamp": "blob:json",
    "integer:timestamp_ms": "blob:json",
    real: "blob:json",
    text: "blob:json",
    "text:json": "blob:json",
    blob: "blob:json",
    "blob:json": "blob:json",
    "blob:bigint": "blob:json",
    numeric: "blob:json",
    "numeric:number": "blob:json",
    "numeric:bigint": "blob:json"
  },
  "blob:bigint": {
    integer: "blob:bigint",
    "integer:boolean": "blob:bigint",
    "integer:timestamp": "blob:bigint",
    "integer:timestamp_ms": "blob:bigint",
    real: "blob:bigint",
    text: "blob:bigint",
    "text:json": "blob:bigint",
    blob: "blob:bigint",
    "blob:json": "blob:bigint",
    "blob:bigint": "blob:bigint",
    numeric: "blob:bigint",
    "numeric:number": "blob:bigint",
    "numeric:bigint": "blob:bigint"
  },
  numeric: {
    integer: "numeric",
    "integer:boolean": "numeric",
    "integer:timestamp": "numeric",
    "integer:timestamp_ms": "numeric",
    real: "numeric",
    text: "numeric",
    "text:json": "numeric",
    blob: "numeric",
    "blob:json": "numeric",
    "blob:bigint": "numeric",
    numeric: "numeric",
    "numeric:number": "numeric",
    "numeric:bigint": "numeric"
  },
  "numeric:number": {
    integer: "numeric:number",
    "integer:boolean": "numeric:number",
    "integer:timestamp": "numeric:number",
    "integer:timestamp_ms": "numeric:number",
    real: "numeric:number",
    text: "numeric:number",
    "text:json": "numeric:number",
    blob: "numeric:number",
    "blob:json": "numeric:number",
    "blob:bigint": "numeric:number",
    numeric: "numeric:number",
    "numeric:number": "numeric:number",
    "numeric:bigint": "numeric:number"
  },
  "numeric:bigint": {
    integer: "numeric:bigint",
    "integer:boolean": "numeric:bigint",
    "integer:timestamp": "numeric:bigint",
    "integer:timestamp_ms": "numeric:bigint",
    real: "numeric:bigint",
    text: "numeric:bigint",
    "text:json": "numeric:bigint",
    blob: "numeric:bigint",
    "blob:json": "numeric:bigint",
    "blob:bigint": "numeric:bigint",
    numeric: "numeric:bigint",
    "numeric:number": "numeric:bigint",
    "numeric:bigint": "numeric:bigint"
  }
};
function resolveUnionType(left, right) {
  return unionsTypeTable[left]?.[right];
}
var refineSqliteCodecs = (extension) => refineCodecs(genericSQLiteCodecs, extension);

// quick-start/node_modules/drizzle-orm/node-sqlite/codecs.js
var nodeSQLiteCodecs = refineSqliteCodecs({
  integer: { normalize: Number },
  "integer:boolean": { normalize: booleanFromInteger },
  "integer:timestamp": { normalize: dateFromStoredSeconds },
  "integer:timestamp_ms": { normalize: dateFromStoredMilliseconds },
  real: { normalize: Number },
  "text:json": { normalize: JSON.parse },
  blob: { normalize: bufferFromBytes },
  "blob:json": { normalize: jsonFromBlob },
  "blob:bigint": { normalize: bigintFromBlob },
  numeric: { normalize: String },
  "numeric:number": { normalize: Number },
  "numeric:bigint": { normalize: BigInt }
});

// quick-start/node_modules/drizzle-orm/logger.js
var ConsoleLogWriter = class {
  static [entityKind] = "ConsoleLogWriter";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  write(message) {
    console.log(message);
  }
}, DefaultLogger = class {
  static [entityKind] = "DefaultLogger";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  writer;
  constructor(config) {
    this.writer = config?.writer ?? new ConsoleLogWriter();
  }
  logQuery(query, params) {
    let stringifiedParams = params.map((p) => {
      try {
        return JSON.stringify(p);
      } catch {
        return String(p);
      }
    }), paramsStr = stringifiedParams.length ? ` -- params: [${stringifiedParams.join(", ")}]` : "";
    this.writer.write(`Query: ${query}${paramsStr}`);
  }
}, NoopLogger = class {
  static [entityKind] = "NoopLogger";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  logQuery() {
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/view-base.js
var SQLiteViewBase = class extends View {
  static [entityKind] = "SQLiteViewBase";
};

// quick-start/node_modules/drizzle-orm/alias.js
var ColumnTableAliasProxyHandler = class {
  table;
  ignoreColumnAlias;
  static [entityKind] = "ColumnTableAliasProxyHandler";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(table, ignoreColumnAlias) {
    this.table = table, this.ignoreColumnAlias = ignoreColumnAlias;
  }
  get(columnObj, prop) {
    return prop === "table" ? this.table : prop === "isAlias" && this.ignoreColumnAlias ? !1 : prop === OriginalColumn && !this.ignoreColumnAlias ? () => columnObj : columnObj[prop];
  }
}, ViewSelectionAliasProxyHandler = class {
  view;
  selection;
  ignoreColumnAlias;
  static [entityKind] = "ViewSelectionAliasProxyHandler";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(view, selection, ignoreColumnAlias) {
    this.view = view, this.selection = selection, this.ignoreColumnAlias = ignoreColumnAlias;
  }
  memo;
  columnHandler;
  get(selection, prop) {
    let value = selection[prop];
    if (typeof value != "object" || value === null) return value;
    let memo = this.memo ??= /* @__PURE__ */ new WeakMap(), result = memo.get(value);
    return result !== void 0 || (isChunk(value, chunkKindOf(value), chunkKinds.column) ? result = new Proxy(value, this.columnHandler ??= new ColumnTableAliasProxyHandler(this.view, this.ignoreColumnAlias)) : isSQLWrapper(value) ? result = value : result = new Proxy(value, this), memo.set(value, result)), result;
  }
}, TableAliasProxyHandler = class {
  alias;
  replaceOriginalName;
  ignoreColumnAlias;
  static [entityKind] = "TableAliasProxyHandler";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(alias, replaceOriginalName, ignoreColumnAlias) {
    this.alias = alias, this.replaceOriginalName = replaceOriginalName, this.ignoreColumnAlias = ignoreColumnAlias;
  }
  /** Alias as identifier, replaces `[Qualifier]` of tables */
  qualifier;
  /** Aliased columns by name, fast path for table columns */
  proxiedColumns;
  /** For other props, columns & qualifier are hot paths and defined in their own variables due to performance benefits */
  memo;
  columnHandler;
  get(target, prop, receiver) {
    if (prop === Qualifier) return this.qualifier ??= sql.identifier(this.alias);
    if (prop === Table.Symbol.IsAlias) return !0;
    if (prop === Table.Symbol.Name) return this.alias;
    if (this.replaceOriginalName && prop === Table.Symbol.OriginalName) return this.alias;
    if (prop === Table.Symbol.Columns) {
      let columns = target[Table.Symbol.Columns];
      return columns && (isChunk(target, chunkKindOf(target), chunkKinds.view) ? this.aliasSelection(columns, receiver) : this.getProxiedColumns(columns, receiver));
    }
    if (prop === ViewBaseConfig) {
      let config = target[ViewBaseConfig], memo = this.memo ??= /* @__PURE__ */ new WeakMap(), result = memo.get(config);
      return result === void 0 && memo.set(config, result = {
        ...config,
        name: this.alias,
        isAlias: !0,
        selectedFields: this.aliasSelection(config.selectedFields, receiver)
      }), result;
    }
    let value = target[prop];
    if (isChunk(value, chunkKindOf(value), chunkKinds.column)) {
      let columns = target[Table.Symbol.Columns];
      if (typeof prop == "string" && columns?.[prop] === value) return this.getProxiedColumns(columns, receiver)[prop];
      let memo = this.memo ??= /* @__PURE__ */ new WeakMap(), result = memo.get(value);
      return result === void 0 && memo.set(value, result = this.aliasColumn(value, receiver)), result;
    }
    return value;
  }
  aliasColumn(column, receiver) {
    return new Proxy(column, this.columnHandler ??= new ColumnTableAliasProxyHandler(receiver, this.ignoreColumnAlias));
  }
  aliasSelection(selection, receiver) {
    let memo = this.memo ??= /* @__PURE__ */ new WeakMap(), result = memo.get(selection);
    return result === void 0 && memo.set(selection, result = new Proxy(selection, new ViewSelectionAliasProxyHandler(receiver, selection, this.ignoreColumnAlias))), result;
  }
  getProxiedColumns(columns, receiver) {
    if (this.proxiedColumns) return this.proxiedColumns;
    let proxiedColumns = {};
    for (let key of Object.keys(columns)) proxiedColumns[key] = this.aliasColumn(columns[key], receiver);
    return this.proxiedColumns = proxiedColumns;
  }
}, SubquerySelectionAliasProxyHandler = class {
  subquery;
  alias;
  static [entityKind] = "SubquerySelectionAliasProxyHandler";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(subquery, alias) {
    this.subquery = subquery, this.alias = alias;
  }
  memo;
  columnHandler;
  get(selection, prop) {
    let value = selection[prop];
    if (typeof value != "object" || value === null) return value;
    let memo = this.memo ??= /* @__PURE__ */ new WeakMap(), result = memo.get(value);
    if (result !== void 0) return result;
    let kind = chunkKindOf(value);
    return isChunk(value, kind, chunkKinds.column) ? result = new Proxy(value, this.columnHandler ??= new ColumnTableAliasProxyHandler(this.subquery, !0)) : isChunk(value, kind, chunkKinds.aliased) ? (result = value.clone(), result.isSelectionField = !0, result.origin = this.alias) : result = value, memo.set(value, result), result;
  }
}, SubqueryAliasProxyHandler = class {
  alias;
  static [entityKind] = "SubqueryAliasProxyHandler";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(alias) {
    this.alias = alias;
  }
  /** Alias as identifier, replaces `[Qualifier]` of subqueries */
  qualifier;
  config;
  selection;
  get(target, prop, receiver) {
    if (prop === Qualifier) return this.qualifier ??= sql.identifier(this.alias);
    if (prop === Table.Symbol.IsAlias) return !0;
    if (prop === Table.Symbol.Name) return this.alias;
    if (prop === Table.Symbol.OriginalName) return target._.alias;
    if (prop !== Table.Symbol.Schema)
      return prop === "_" ? this.config ??= {
        ...target._,
        alias: this.alias,
        isWith: !0,
        selectedFields: this.aliasSelection(target, receiver)
      } : prop === Table.Symbol.Columns ? this.aliasSelection(target, receiver) : target[prop];
  }
  aliasSelection(target, receiver) {
    return this.selection ??= new Proxy(target._.selectedFields, new SubquerySelectionAliasProxyHandler(receiver, this.alias));
  }
}, ColumnAliasProxyHandler = class {
  alias;
  static [entityKind] = "ColumnAliasProxyHandler";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(alias) {
    this.alias = alias;
  }
  get(target, prop) {
    return prop === "isAlias" ? !0 : prop === "name" ? this.alias : prop === "keyAsName" ? !1 : prop === OriginalColumn ? () => target : target[prop];
  }
}, RelationTableAliasProxyHandler = class {
  alias;
  static [entityKind] = "RelationTableAliasProxyHandler";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(alias) {
    this.alias = alias;
  }
  get(target, prop) {
    return prop === "sourceTable" ? aliasedTable(target.sourceTable, this.alias) : target[prop];
  }
};
function aliasedTable(table, tableAlias) {
  return isChunk(table, chunkKindOf(table), chunkKinds.subquery) ? new Proxy(table, new SubqueryAliasProxyHandler(tableAlias)) : new Proxy(table, new TableAliasProxyHandler(tableAlias, !1, !1));
}
function aliasedTableSQL(table) {
  let schema = table[Table.Symbol.Schema], name = sql.identifier(table[Table.Symbol.OriginalName]);
  return schema ? sql`${sql.identifier(schema)}.${name} ${table}` : sql`${name} ${table}`;
}
function aliasedColumn(column, alias) {
  return new Proxy(column, new ColumnAliasProxyHandler(alias));
}
Column.prototype.as = function(alias) {
  return aliasedColumn(this, alias);
};
function getOriginalColumnFromAlias(column) {
  return column[OriginalColumn]();
}

// quick-start/node_modules/drizzle-orm/selection-proxy.js
var SelectionProxyHandler = class SelectionProxyHandler2 {
  static [entityKind] = "SelectionProxyHandler";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  config;
  constructor(config) {
    this.config = { ...config };
  }
  get(subquery, prop, receiver) {
    if (prop === "_") return {
      ...subquery._,
      selectedFields: new Proxy(subquery._.selectedFields, this)
    };
    if (prop === ViewBaseConfig) return {
      ...subquery[ViewBaseConfig],
      selectedFields: new Proxy(subquery[ViewBaseConfig].selectedFields, this)
    };
    if (typeof prop == "symbol") return subquery[prop];
    let sourceKind = chunkKindOf(subquery), value = (isChunk(subquery, sourceKind, chunkKinds.subquery) ? subquery._.selectedFields : isChunk(subquery, sourceKind, chunkKinds.view) ? subquery[ViewBaseConfig].selectedFields : subquery)[prop];
    if (value === void 0 && prop === "getSQL") {
      let target = subquery[prop];
      return typeof target != "function" ? target : target.bind(receiver ?? subquery);
    }
    let valueKind = chunkKindOf(value);
    if (isChunk(value, valueKind, chunkKinds.aliased)) {
      if (this.config.sqlAliasedBehavior === "sql" && !value.isSelectionField) return value.sql;
      let newValue = value.clone();
      return newValue.isSelectionField = !0, newValue.origin = this.config.alias, newValue;
    }
    if (isChunk(value, valueKind, chunkKinds.sql)) {
      if (this.config.sqlBehavior === "sql") return value;
      throw new Error(`You tried to reference "${prop}" field from a subquery, which is a raw SQL field, but it doesn't have an alias declared. Please add an alias to the field using ".as('alias')" method.`);
    }
    return isChunk(value, valueKind, chunkKinds.column) ? this.config.alias ? new Proxy(value, new ColumnTableAliasProxyHandler(new Proxy(value.table, new TableAliasProxyHandler(this.config.alias, this.config.replaceOriginalName ?? !1, !0)), !0)) : value : typeof value != "object" || value === null ? value : new Proxy(value, new SelectionProxyHandler2(this.config));
  }
};

// quick-start/node_modules/drizzle-orm/query-builders/query-builder.js
var TypedQueryBuilder = class {
  static [entityKind] = "TypedQueryBuilder";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  getSelectedFields() {
    return this._.selectedFields;
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/query-builders/select.js
var SQLiteSelectBuilder = class {
  builder;
  static [entityKind] = "SQLiteSelectBuilder";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  fields;
  session;
  dialect;
  withList;
  distinct;
  constructor(config, builder = SQLiteSelectBase) {
    this.builder = builder, this.fields = config.fields, this.session = config.session, this.dialect = config.dialect, this.withList = config.withList, this.distinct = config.distinct;
  }
  from(source) {
    let isPartialSelect = !!this.fields, fields;
    return this.fields ? fields = this.fields : is(source, Subquery) ? fields = Object.fromEntries(Object.keys(source._.selectedFields).map((key) => [key, source[key]])) : is(source, SQLiteViewBase) ? fields = source[ViewBaseConfig].selectedFields : is(source, SQL) ? fields = {} : fields = getTableColumns(source), new this.builder({
      table: source,
      fields,
      isPartialSelect,
      session: this.session,
      dialect: this.dialect,
      withList: this.withList ?? [],
      distinct: this.distinct
    });
  }
}, SQLiteSelectBase = class extends TypedQueryBuilder {
  static [entityKind] = "SQLiteSelectQueryBuilder";
  _;
  /** @internal */
  config;
  joinsNotNullableMap;
  tableName;
  isPartialSelect;
  session;
  dialect;
  constructor({ table, fields, isPartialSelect, session, dialect, withList, distinct }) {
    super(), this.config = {
      withList,
      table,
      fields: { ...fields },
      distinct,
      setOperators: []
    }, this.isPartialSelect = isPartialSelect, this.session = session, this.dialect = dialect, this._ = {
      selectedFields: fields,
      config: this.config
    }, this.tableName = getTableLikeName(table), this.joinsNotNullableMap = typeof this.tableName == "string" ? { [this.tableName]: !0 } : {};
  }
  createJoin(joinType) {
    return (table, on) => {
      let baseTableName = this.tableName, tableName = getTableLikeName(table);
      if (typeof tableName == "string" && this.config.joins?.some((join) => join.alias === tableName)) throw new Error(`Alias "${tableName}" is already used in this query`);
      if (this.config.fieldsFlat = void 0, this.config.mapper = void 0, !this.isPartialSelect && (Object.keys(this.joinsNotNullableMap).length === 1 && typeof baseTableName == "string" && (this.config.fields = { [baseTableName]: this.config.fields }), typeof tableName == "string" && !is(table, SQL))) {
        let selection = is(table, Subquery) ? table._.selectedFields : is(table, View) ? table[ViewBaseConfig].selectedFields : table[Table.Symbol.Columns];
        this.config.fields[tableName] = selection;
      }
      if (typeof on == "function" && (on = on(new Proxy(this.config.fields, new SelectionProxyHandler({
        sqlAliasedBehavior: "sql",
        sqlBehavior: "sql"
      })))), this.config.joins || (this.config.joins = []), this.config.joins.push({
        on,
        table,
        joinType,
        alias: tableName
      }), typeof tableName == "string") switch (joinType) {
        case "left":
          this.joinsNotNullableMap[tableName] = !1;
          break;
        case "right":
          this.joinsNotNullableMap = Object.fromEntries(Object.entries(this.joinsNotNullableMap).map(([key]) => [key, !1])), this.joinsNotNullableMap[tableName] = !0;
          break;
        case "cross":
        case "inner":
          this.joinsNotNullableMap[tableName] = !0;
          break;
        case "full":
          this.joinsNotNullableMap = Object.fromEntries(Object.entries(this.joinsNotNullableMap).map(([key]) => [key, !1])), this.joinsNotNullableMap[tableName] = !1;
      }
      return this;
    };
  }
  /**
  * Executes a `left join` operation by adding another table to the current query.
  *
  * Calling this method associates each row of the table with the corresponding row from the joined table, if a match is found. If no matching row exists, it sets all columns of the joined table to null.
  *
  * See docs: {@link https://orm.drizzle.team/docs/joins#left-join}
  *
  * @param table the table to join.
  * @param on the `on` clause.
  *
  * @example
  *
  * ```ts
  * // Select all users and their pets
  * const usersWithPets: { user: User; pets: Pet | null; }[] = await db.select()
  *   .from(users)
  *   .leftJoin(pets, eq(users.id, pets.ownerId))
  *
  * // Select userId and petId
  * const usersIdsAndPetIds: { userId: number; petId: number | null; }[] = await db.select({
  *   userId: users.id,
  *   petId: pets.id,
  * })
  *   .from(users)
  *   .leftJoin(pets, eq(users.id, pets.ownerId))
  * ```
  */
  leftJoin = this.createJoin("left");
  /**
  * Executes a `right join` operation by adding another table to the current query.
  *
  * Calling this method associates each row of the joined table with the corresponding row from the main table, if a match is found. If no matching row exists, it sets all columns of the main table to null.
  *
  * See docs: {@link https://orm.drizzle.team/docs/joins#right-join}
  *
  * @param table the table to join.
  * @param on the `on` clause.
  *
  * @example
  *
  * ```ts
  * // Select all users and their pets
  * const usersWithPets: { user: User | null; pets: Pet; }[] = await db.select()
  *   .from(users)
  *   .rightJoin(pets, eq(users.id, pets.ownerId))
  *
  * // Select userId and petId
  * const usersIdsAndPetIds: { userId: number | null; petId: number; }[] = await db.select({
  *   userId: users.id,
  *   petId: pets.id,
  * })
  *   .from(users)
  *   .rightJoin(pets, eq(users.id, pets.ownerId))
  * ```
  */
  rightJoin = this.createJoin("right");
  /**
  * Executes an `inner join` operation, creating a new table by combining rows from two tables that have matching values.
  *
  * Calling this method retrieves rows that have corresponding entries in both joined tables. Rows without matching entries in either table are excluded, resulting in a table that includes only matching pairs.
  *
  * See docs: {@link https://orm.drizzle.team/docs/joins#inner-join}
  *
  * @param table the table to join.
  * @param on the `on` clause.
  *
  * @example
  *
  * ```ts
  * // Select all users and their pets
  * const usersWithPets: { user: User; pets: Pet; }[] = await db.select()
  *   .from(users)
  *   .innerJoin(pets, eq(users.id, pets.ownerId))
  *
  * // Select userId and petId
  * const usersIdsAndPetIds: { userId: number; petId: number; }[] = await db.select({
  *   userId: users.id,
  *   petId: pets.id,
  * })
  *   .from(users)
  *   .innerJoin(pets, eq(users.id, pets.ownerId))
  * ```
  */
  innerJoin = this.createJoin("inner");
  /**
  * Executes a `full join` operation by combining rows from two tables into a new table.
  *
  * Calling this method retrieves all rows from both main and joined tables, merging rows with matching values and filling in `null` for non-matching columns.
  *
  * See docs: {@link https://orm.drizzle.team/docs/joins#full-join}
  *
  * @param table the table to join.
  * @param on the `on` clause.
  *
  * @example
  *
  * ```ts
  * // Select all users and their pets
  * const usersWithPets: { user: User | null; pets: Pet | null; }[] = await db.select()
  *   .from(users)
  *   .fullJoin(pets, eq(users.id, pets.ownerId))
  *
  * // Select userId and petId
  * const usersIdsAndPetIds: { userId: number | null; petId: number | null; }[] = await db.select({
  *   userId: users.id,
  *   petId: pets.id,
  * })
  *   .from(users)
  *   .fullJoin(pets, eq(users.id, pets.ownerId))
  * ```
  */
  fullJoin = this.createJoin("full");
  /**
  * Executes a `cross join` operation by combining rows from two tables into a new table.
  *
  * Calling this method retrieves all rows from both main and joined tables, merging all rows from each table.
  *
  * See docs: {@link https://orm.drizzle.team/docs/joins#cross-join}
  *
  * @param table the table to join.
  *
  * @example
  *
  * ```ts
  * // Select all users, each user with every pet
  * const usersWithPets: { user: User; pets: Pet; }[] = await db.select()
  *   .from(users)
  *   .crossJoin(pets)
  *
  * // Select userId and petId
  * const usersIdsAndPetIds: { userId: number; petId: number; }[] = await db.select({
  *   userId: users.id,
  *   petId: pets.id,
  * })
  *   .from(users)
  *   .crossJoin(pets)
  * ```
  */
  crossJoin = this.createJoin("cross");
  createSetOperator(type, isAll) {
    return (rightSelection) => {
      let rightSelect = typeof rightSelection == "function" ? rightSelection(getSQLiteSetOperators()) : rightSelection;
      if (!haveSameKeys(this.getSelectedFields(), rightSelect.getSelectedFields())) throw new Error("Set operator error (union / intersect / except): selected fields are not the same or are in a different order");
      return this.config.setOperators.push({
        type,
        isAll,
        rightSelect
      }), this;
    };
  }
  /**
  * Adds `union` set operator to the query.
  *
  * Calling this method will combine the result sets of the `select` statements and remove any duplicate rows that appear across them.
  *
  * See docs: {@link https://orm.drizzle.team/docs/set-operations#union}
  *
  * @example
  *
  * ```ts
  * // Select all unique names from customers and users tables
  * await db.select({ name: users.name })
  *   .from(users)
  *   .union(
  *     db.select({ name: customers.name }).from(customers)
  *   );
  * // or
  * import { union } from 'drizzle-orm/sqlite-core'
  *
  * await union(
  *   db.select({ name: users.name }).from(users),
  *   db.select({ name: customers.name }).from(customers)
  * );
  * ```
  */
  union = this.createSetOperator("union", !1);
  /**
  * Adds `union all` set operator to the query.
  *
  * Calling this method will combine the result-set of the `select` statements and keep all duplicate rows that appear across them.
  *
  * See docs: {@link https://orm.drizzle.team/docs/set-operations#union-all}
  *
  * @example
  *
  * ```ts
  * // Select all transaction ids from both online and in-store sales
  * await db.select({ transaction: onlineSales.transactionId })
  *   .from(onlineSales)
  *   .unionAll(
  *     db.select({ transaction: inStoreSales.transactionId }).from(inStoreSales)
  *   );
  * // or
  * import { unionAll } from 'drizzle-orm/sqlite-core'
  *
  * await unionAll(
  *   db.select({ transaction: onlineSales.transactionId }).from(onlineSales),
  *   db.select({ transaction: inStoreSales.transactionId }).from(inStoreSales)
  * );
  * ```
  */
  unionAll = this.createSetOperator("union", !0);
  /**
  * Adds `intersect` set operator to the query.
  *
  * Calling this method will retain only the rows that are present in both result sets and eliminate duplicates.
  *
  * See docs: {@link https://orm.drizzle.team/docs/set-operations#intersect}
  *
  * @example
  *
  * ```ts
  * // Select course names that are offered in both departments A and B
  * await db.select({ courseName: depA.courseName })
  *   .from(depA)
  *   .intersect(
  *     db.select({ courseName: depB.courseName }).from(depB)
  *   );
  * // or
  * import { intersect } from 'drizzle-orm/sqlite-core'
  *
  * await intersect(
  *   db.select({ courseName: depA.courseName }).from(depA),
  *   db.select({ courseName: depB.courseName }).from(depB)
  * );
  * ```
  */
  intersect = this.createSetOperator("intersect", !1);
  /**
  * Adds `except` set operator to the query.
  *
  * Calling this method will retrieve all unique rows from the left query, except for the rows that are present in the result set of the right query.
  *
  * See docs: {@link https://orm.drizzle.team/docs/set-operations#except}
  *
  * @example
  *
  * ```ts
  * // Select all courses offered in department A but not in department B
  * await db.select({ courseName: depA.courseName })
  *   .from(depA)
  *   .except(
  *     db.select({ courseName: depB.courseName }).from(depB)
  *   );
  * // or
  * import { except } from 'drizzle-orm/sqlite-core'
  *
  * await except(
  *   db.select({ courseName: depA.courseName }).from(depA),
  *   db.select({ courseName: depB.courseName }).from(depB)
  * );
  * ```
  */
  except = this.createSetOperator("except", !1);
  /** @internal */
  addSetOperators(setOperators) {
    return this.config.setOperators.push(...setOperators), this;
  }
  /**
  * Adds a `where` clause to the query.
  *
  * Calling this method will select only those rows that fulfill a specified condition.
  *
  * See docs: {@link https://orm.drizzle.team/docs/select#filtering}
  *
  * @param where the `where` clause.
  *
  * @example
  * You can use conditional operators and `sql function` to filter the rows to be selected.
  *
  * ```ts
  * // Select all cars with green color
  * await db.select().from(cars).where(eq(cars.color, 'green'));
  * // or
  * await db.select().from(cars).where(sql`${cars.color} = 'green'`)
  * ```
  *
  * You can logically combine conditional operators with `and()` and `or()` operators:
  *
  * ```ts
  * // Select all BMW cars with a green color
  * await db.select().from(cars).where(and(eq(cars.color, 'green'), eq(cars.brand, 'BMW')));
  *
  * // Select all cars with the green or blue color
  * await db.select().from(cars).where(or(eq(cars.color, 'green'), eq(cars.color, 'blue')));
  * ```
  */
  where(where) {
    return typeof where == "function" && (where = where(new Proxy(this.config.fields, new SelectionProxyHandler({
      sqlAliasedBehavior: "sql",
      sqlBehavior: "sql"
    })))), this.config.where = where, this;
  }
  /**
  * Adds a `having` clause to the query.
  *
  * Calling this method will select only those rows that fulfill a specified condition. It is typically used with aggregate functions to filter the aggregated data based on a specified condition.
  *
  * See docs: {@link https://orm.drizzle.team/docs/select#aggregations}
  *
  * @param having the `having` clause.
  *
  * @example
  *
  * ```ts
  * // Select all brands with more than one car
  * await db.select({
  * 	brand: cars.brand,
  * 	count: sql<number>`cast(count(${cars.id}) as int)`,
  * })
  *   .from(cars)
  *   .groupBy(cars.brand)
  *   .having(({ count }) => gt(count, 1));
  * ```
  */
  having(having) {
    return typeof having == "function" && (having = having(new Proxy(this.config.fields, new SelectionProxyHandler({
      sqlAliasedBehavior: "sql",
      sqlBehavior: "sql"
    })))), this.config.having = having, this;
  }
  groupBy(...columns) {
    if (typeof columns[0] == "function") {
      let groupBy = columns[0](new Proxy(this.config.fields, new SelectionProxyHandler({
        sqlAliasedBehavior: "alias",
        sqlBehavior: "sql"
      })));
      this.config.groupBy = Array.isArray(groupBy) ? groupBy : [groupBy];
    } else this.config.groupBy = columns;
    return this;
  }
  orderBy(...columns) {
    if (typeof columns[0] == "function") {
      let orderBy = columns[0](new Proxy(this.config.fields, new SelectionProxyHandler({
        sqlAliasedBehavior: "alias",
        sqlBehavior: "sql"
      }))), orderByArray = Array.isArray(orderBy) ? orderBy : [orderBy];
      this.config.setOperators.length > 0 ? this.config.setOperators.at(-1).orderBy = orderByArray : this.config.orderBy = orderByArray;
    } else {
      let orderByArray = columns;
      this.config.setOperators.length > 0 ? this.config.setOperators.at(-1).orderBy = orderByArray : this.config.orderBy = orderByArray;
    }
    return this;
  }
  /**
  * Adds a `limit` clause to the query.
  *
  * Calling this method will set the maximum number of rows that will be returned by this query.
  *
  * See docs: {@link https://orm.drizzle.team/docs/select#limit--offset}
  *
  * @param limit the `limit` clause.
  *
  * @example
  *
  * ```ts
  * // Get the first 10 people from this query.
  * await db.select().from(people).limit(10);
  * ```
  */
  limit(limit) {
    return this.config.setOperators.length > 0 ? this.config.setOperators.at(-1).limit = limit : this.config.limit = limit, this;
  }
  /**
  * Adds an `offset` clause to the query.
  *
  * Calling this method will skip a number of rows when returning results from this query.
  *
  * See docs: {@link https://orm.drizzle.team/docs/select#limit--offset}
  *
  * @param offset the `offset` clause.
  *
  * @example
  *
  * ```ts
  * // Get the 10th-20th people from this query.
  * await db.select().from(people).offset(10).limit(10);
  * ```
  */
  offset(offset) {
    return this.config.setOperators.length > 0 ? this.config.setOperators.at(-1).offset = offset : this.config.offset = offset, this;
  }
  getSQL() {
    return this.config.fieldsFlat ??= orderSelectedFields(this.config.fields, void 0, this.dialect.codecs), this.dialect.buildSelectQuery(this.config);
  }
  toSQL() {
    return this.dialect.sqlToQuery(this.getSQL());
  }
  as(alias) {
    return new Proxy(new Subquery(this.getSQL(), this.config.fields, alias), new SelectionProxyHandler({
      alias,
      sqlAliasedBehavior: "alias",
      sqlBehavior: "error"
    }));
  }
  /** @internal */
  getSelectedFields() {
    return new Proxy(this.config.fields, new SelectionProxyHandler({
      alias: this.tableName,
      sqlAliasedBehavior: "alias",
      sqlBehavior: "error"
    }));
  }
  $dynamic() {
    return this;
  }
  /**
  * Prepares the query on the session, for every runtime. The runtime's builder narrows the return type.
  *
  * @internal
  */
  _prepare(prepare = !1) {
    let query = this.dialect.sqlToQuery(this.getSQL()), fieldsList = this.config.fieldsFlat, mapper = this.config.mapper ??= this.dialect.mapperGenerators.rows(fieldsList, resolveNullableObjectPaths(fieldsList, this.joinsNotNullableMap));
    return this.session.prepareQuery(query, "arrays", prepare, "all", mapper);
  }
};
function createSetOperator(type, isAll) {
  return (leftSelect, rightSelect, ...restSelects) => {
    let setOperators = [rightSelect, ...restSelects].map((select) => ({
      type,
      isAll,
      rightSelect: select
    }));
    for (let setOperator of setOperators) if (!haveSameKeys(leftSelect.getSelectedFields(), setOperator.rightSelect.getSelectedFields())) throw new Error("Set operator error (union / intersect / except): selected fields are not the same or are in a different order");
    return leftSelect.addSetOperators(setOperators);
  };
}
var getSQLiteSetOperators = () => ({
  union,
  unionAll,
  intersect,
  except
}), union = createSetOperator("union", !1), unionAll = createSetOperator("union", !0), intersect = createSetOperator("intersect", !1), except = createSetOperator("except", !1);

// quick-start/node_modules/drizzle-orm/sql/expressions/conditions.js
function bindIfParam(value, column) {
  if (isDriverValueEncoder(column) && !isSQLWrapper(value)) {
    let kind = chunkKindOf(value);
    if (kind !== chunkKinds.param && kind !== chunkKinds.placeholder && kind !== chunkKinds.column && kind !== chunkKinds.table && kind !== chunkKinds.view) return new Param(value, column);
  }
  return value;
}
var checkColumnWithValue = (column, op, value) => new SQL([
  column,
  op,
  bindIfParam(value, column)
]), eq = (left, right) => checkColumnWithValue(left, commonStringChunks[" = "], right), ne = (left, right) => checkColumnWithValue(left, commonStringChunks[" <> "], right), joinConditions = (conditions, separatorWithParenChunk) => {
  let chunks = new Array(conditions.length * 2 + 1), lastIdx = conditions.length - 1;
  chunks[0] = commonStringChunks["(("];
  for (let i = 0; i < lastIdx; i++)
    chunks[i * 2 + 1] = conditions[i], chunks[i * 2 + 2] = separatorWithParenChunk;
  return chunks[lastIdx * 2 + 1] = conditions[lastIdx], chunks[lastIdx * 2 + 2] = commonStringChunks["))"], new SQL(chunks);
};
function and(...unfilteredConditions) {
  let conditions = unfilteredConditions.filter((c) => c !== void 0);
  if (conditions.length !== 0)
    return conditions.length === 1 ? new SQL(conditions) : joinConditions(conditions, commonStringChunks[") and ("]);
}
function or(...unfilteredConditions) {
  let conditions = unfilteredConditions.filter((c) => c !== void 0);
  if (conditions.length !== 0)
    return conditions.length === 1 ? new SQL(conditions) : joinConditions(conditions, commonStringChunks[") or ("]);
}
function not(condition) {
  if (condition)
    return is(condition, SQL) ? sql`not (${condition})` : sql`not ${condition}`;
}
var gt = (left, right) => checkColumnWithValue(left, commonStringChunks[" > "], right), gte = (left, right) => checkColumnWithValue(left, commonStringChunks[" >= "], right), lt = (left, right) => checkColumnWithValue(left, commonStringChunks[" < "], right), lte = (left, right) => checkColumnWithValue(left, commonStringChunks[" <= "], right);
function inArray(column, values) {
  return Array.isArray(values) ? values.length === 0 ? new SQL([commonStringChunks["1 = 0"]]) : new SQL([
    column,
    commonStringChunks[" in "],
    values.map((v) => bindIfParam(v, column))
  ]) : checkColumnWithValue(column, commonStringChunks[" in "], values);
}
function notInArray(column, values) {
  return Array.isArray(values) ? values.length === 0 ? new SQL([commonStringChunks["1 = 1"]]) : new SQL([
    column,
    commonStringChunks[" not in "],
    values.map((v) => bindIfParam(v, column))
  ]) : checkColumnWithValue(column, commonStringChunks[" not in "], values);
}
function isNull(value) {
  return sql`(${value} is null)`;
}
function isNotNull(value) {
  return sql`(${value} is not null)`;
}
function exists(subquery) {
  return sql`exists ${subquery}`;
}
function notExists(subquery) {
  return sql`not exists ${subquery}`;
}
function between(column, min, max) {
  return sql`${column} between ${bindIfParam(min, column)} and ${bindIfParam(max, column)}`;
}
function notBetween(column, min, max) {
  return sql`${column} not between ${bindIfParam(min, column)} and ${bindIfParam(max, column)}`;
}
function like(column, value) {
  return sql`${column} like ${value}`;
}
function notLike(column, value) {
  return sql`${column} not like ${value}`;
}
function ilike(column, value) {
  return sql`${column} ilike ${value}`;
}
function notIlike(column, value) {
  return sql`${column} not ilike ${value}`;
}
function arrayContains(column, values) {
  if (Array.isArray(values)) {
    if (values.length === 0) throw new Error("arrayContains requires at least one value");
    let par = bindIfParam(values, column), array = sql`${Array.isArray(par) ? new Param(par) : par}`;
    return sql`${column} @> ${array}`;
  }
  return sql`${column} @> ${bindIfParam(values, column)}`;
}
function arrayContained(column, values) {
  if (Array.isArray(values)) {
    if (values.length === 0) throw new Error("arrayContained requires at least one value");
    let par = bindIfParam(values, column), array = sql`${Array.isArray(par) ? new Param(par) : par}`;
    return sql`${column} <@ ${array}`;
  }
  return sql`${column} <@ ${bindIfParam(values, column)}`;
}
function arrayOverlaps(column, values) {
  if (Array.isArray(values)) {
    if (values.length === 0) throw new Error("arrayOverlaps requires at least one value");
    let par = bindIfParam(values, column), array = sql`${Array.isArray(par) ? new Param(par) : par}`;
    return sql`${column} && ${array}`;
  }
  return sql`${column} && ${bindIfParam(values, column)}`;
}

// quick-start/node_modules/drizzle-orm/sql/expressions/select.js
function asc(column) {
  return sql`${column} asc`;
}
function desc(column) {
  return sql`${column} desc`;
}

// quick-start/node_modules/drizzle-orm/relations.js
var Relation = class {
  targetTableName;
  static [entityKind] = "RelationV2";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  fieldName;
  sourceColumns;
  targetColumns;
  alias;
  where;
  sourceTable;
  targetTable;
  through;
  throughTable;
  isFilterReversed;
  constructor(targetTable, targetTableName) {
    this.targetTableName = targetTableName, this.targetTable = targetTable;
  }
}, One = class extends Relation {
  static [entityKind] = "OneV2";
  relationType = "one";
  optional;
  constructor(tables, targetTable, targetTableName, config) {
    if (super(targetTable, targetTableName), this.alias = config?.alias, config && "where" in config) {
      if (config.where === void 0) throw new Error("Unexpected 'undefined' in filter value. Use 'EmptyFilter' if you want the filter field to be skipped.");
      this.where = config.where;
    } else this.where = EmptyFilter;
    let from = config?.from ? Array.isArray(config.from) ? config.from : [config.from] : void 0, to = config?.to ? Array.isArray(config.to) ? config.to : [config.to] : void 0;
    if (from) {
      for (let { _: { through } } of from) through && (this.throughTable ??= tables[through._.tableName]);
      this.sourceColumns = from;
    }
    if (to) {
      for (let { _: { through } } of to) through && (this.throughTable ??= tables[through._.tableName]);
      this.targetColumns = to;
    }
    this.throughTable && (this.through = {
      source: from?.flatMap((c) => c._.through ?? []) ?? [],
      target: to?.flatMap((c) => c._.through ?? []) ?? []
    }), this.optional = config?.optional ?? !0;
  }
}, Many = class extends Relation {
  config;
  static [entityKind] = "ManyV2";
  relationType = "many";
  constructor(tables, targetTable, targetTableName, config) {
    if (super(targetTable, targetTableName), this.config = config, this.alias = config?.alias, config && "where" in config) {
      if (config.where === void 0) throw new Error("Unexpected 'undefined' in filter value. Use 'EmptyFilter' if you want the filter field to be skipped.");
      this.where = config.where;
    } else this.where = EmptyFilter;
    let from = config?.from ? Array.isArray(config.from) ? config.from : [config.from] : void 0, to = config?.to ? Array.isArray(config.to) ? config.to : [config.to] : void 0;
    if (from) {
      for (let { _: { through } } of from) through && (this.throughTable ??= tables[through._.tableName]);
      this.sourceColumns = from;
    }
    if (to) {
      for (let { _: { through } } of to) through && (this.throughTable ??= tables[through._.tableName]);
      this.targetColumns = to;
    }
    this.throughTable && (this.through = {
      source: from?.flatMap((c) => c._.through ?? []) ?? [],
      target: to?.flatMap((c) => c._.through ?? []) ?? []
    });
  }
}, AggregatedField = class {
  static [entityKind] = "AggregatedField";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  table;
  onTable(table) {
    return this.table = table, this;
  }
}, Count = class extends AggregatedField {
  static [entityKind] = "AggregatedFieldCount";
  query;
  getSQL() {
    if (!this.query) {
      if (!this.table) throw new Error("Table must be set before building aggregate field");
      this.query = new SQL(getTableAsAliasSQL(this.table, [
        commonStringChunks["select count(*) as "],
        sql.identifier("r"),
        commonStringChunks[" from "]
      ])).mapWith(Number);
    }
    return this.query;
  }
}, operators = {
  and,
  between,
  eq,
  exists,
  gt,
  gte,
  ilike,
  inArray,
  arrayContains,
  arrayContained,
  arrayOverlaps,
  isNull,
  isNotNull,
  like,
  lt,
  lte,
  ne,
  not,
  notBetween,
  notExists,
  notLike,
  notIlike,
  notInArray,
  or,
  sql
}, orderByOperators = {
  sql,
  asc,
  desc
};
function mapRelationalRow(rows, isOne, buildQueryResultSelection, parseJson = !1, parseJsonIfString = !1, useJsonMappers = !0) {
  let maxIdx = isOne ? 1 : rows.length, decoders = buildQueryResultSelection.map(({ field, fieldType, codec, arrayDimensions, subqueryDecoder }) => {
    let decoder;
    switch (fieldType) {
      case "Column":
        decoder = field;
        break;
      case "SQL":
        decoder = field.decoder;
        break;
      case "SQL.Aliased":
        decoder = field.sql.decoder;
        break;
      case "Subquery":
        decoder = subqueryDecoder ?? noopDecoder;
        break;
      case "Nested":
        decoder = noopDecoder;
        break;
      default:
        decoder = field.getSQL().decoder;
    }
    return useJsonMappers && field.mapFromJsonValue ? (v) => field.mapFromJsonValue(v) : decoder.mapFromDriverValue.isNoop ? codec ? (value) => codec(value, arrayDimensions) : void 0 : codec ? (value) => decoder.mapFromDriverValue(codec(value, arrayDimensions)) : (value) => decoder.mapFromDriverValue(value);
  });
  for (let i = 0; i < maxIdx; ++i) {
    let row = isOne ? rows : rows[i];
    for (let selectionItemIdx = 0; selectionItemIdx < buildQueryResultSelection.length; ++selectionItemIdx) {
      let selectionItem = buildQueryResultSelection[selectionItemIdx];
      if (selectionItem.selection) {
        if (row[selectionItem.key] === null) continue;
        if (parseJson) {
          if (row[selectionItem.key] = JSON.parse(row[selectionItem.key]), row[selectionItem.key] === null) continue;
        } else parseJsonIfString && typeof row[selectionItem.key] == "string" && (row[selectionItem.key] = JSON.parse(row[selectionItem.key]));
        if (selectionItem.isArray) {
          mapRelationalRow(row[selectionItem.key], !1, selectionItem.selection, !1, parseJsonIfString);
          continue;
        }
        mapRelationalRow(row[selectionItem.key], !0, selectionItem.selection, !1, parseJsonIfString);
        continue;
      }
      if (row[selectionItem.key] === null) continue;
      let decoder = decoders[selectionItemIdx];
      decoder && (row[selectionItem.key] = decoder(row[selectionItem.key]));
    }
  }
  return rows;
}
function mapRelationalRowFromArrays(rows, isOne, buildQueryResultSelection, parseJson = !1, parseJsonIfString = !1) {
  let maxIdx = isOne ? 1 : rows.length, decoders = buildQueryResultSelection.map(({ field, fieldType, codec, arrayDimensions, subqueryDecoder }) => {
    let decoder;
    switch (fieldType) {
      case "Column":
        decoder = field;
        break;
      case "SQL":
        decoder = field.decoder;
        break;
      case "SQL.Aliased":
        decoder = field.sql.decoder;
        break;
      case "Subquery":
        decoder = subqueryDecoder ?? noopDecoder;
        break;
      case "Nested":
        decoder = noopDecoder;
        break;
      default:
        decoder = field.getSQL().decoder;
    }
    return decoder.mapFromDriverValue.isNoop ? codec ? (value) => codec(value, arrayDimensions) : void 0 : codec ? (value) => decoder.mapFromDriverValue(codec(value, arrayDimensions)) : (value) => decoder.mapFromDriverValue(value);
  }), results = new Array(maxIdx);
  for (let i = 0; i < maxIdx; ++i) {
    let row = isOne ? rows : rows[i], result = {};
    for (let selectionItemIdx = 0; selectionItemIdx < buildQueryResultSelection.length; ++selectionItemIdx) {
      let selectionItem = buildQueryResultSelection[selectionItemIdx], value = row[selectionItemIdx];
      if (selectionItem.selection) {
        if (value === null) {
          result[selectionItem.key] = null;
          continue;
        }
        if (parseJson) {
          if (value = JSON.parse(value), value === null) {
            result[selectionItem.key] = null;
            continue;
          }
        } else parseJsonIfString && typeof value == "string" && (value = JSON.parse(value));
        selectionItem.isArray ? mapRelationalRow(value, !1, selectionItem.selection, !1, parseJsonIfString) : mapRelationalRow(value, !0, selectionItem.selection, !1, parseJsonIfString), result[selectionItem.key] = value;
        continue;
      }
      if (value === null) {
        result[selectionItem.key] = null;
        continue;
      }
      let decoder = decoders[selectionItemIdx];
      result[selectionItem.key] = decoder ? decoder(value) : value;
    }
    results[i] = result;
  }
  return isOne ? results[0] : results;
}
function makeDefaultRqbMapper({ selection, isFirst, parseJson, parseJsonIfString, rootJsonMappers, arrayModeRoot }) {
  return ((rows) => isFirst && !rows[0] ? rows[0] : arrayModeRoot ? mapRelationalRowFromArrays(isFirst ? rows[0] : rows, isFirst, selection, parseJson, parseJsonIfString) : mapRelationalRow(isFirst ? rows[0] : rows, isFirst, selection, parseJson, parseJsonIfString, rootJsonMappers));
}
function makeJitRqbMapperInner(selection, rowExpr, selectionVar, parseJson, parseJsonIfString, useJsonMappers, preFn, counter, accessByIdx) {
  let bodyStmts = [], literalEntries = [], hasWork = !1, fieldVars = selection.map(() => `c${counter.n++}`), destructurePieces = selection.map((item, idx) => accessByIdx ? fieldVars[idx] : `${JSON.stringify(item.key)}: ${fieldVars[idx]}`);
  bodyStmts.push(accessByIdx ? `let [ ${destructurePieces.join(", ")} ] = ${rowExpr};` : `let { ${destructurePieces.join(", ")} } = ${rowExpr};`);
  for (let [idx, { field, fieldType, key, codec, isArray, selection: innerSelection, arrayDimensions, subqueryDecoder }] of selection.entries()) {
    let sel = `${selectionVar}[${idx}]`, keyStr = JSON.stringify(key), slot = fieldVars[idx];
    if (innerSelection) {
      parseJson ? (bodyStmts.push(`if (${slot} !== null) ${slot} = JSON.parse(${slot});`), hasWork = !0) : parseJsonIfString && (bodyStmts.push(`if (typeof ${slot} === 'string') ${slot} = JSON.parse(${slot});`), hasWork = !0);
      let nestedSelVar = `s${counter.n++}`, savedPreFnLen = preFn.length;
      if (preFn.push(`const { selection: ${nestedSelVar} } = ${sel};`), isArray) {
        let j = `j${counter.n++}`, inner = makeJitRqbMapperInner(innerSelection, `${slot}[${j}]`, nestedSelVar, !1, parseJsonIfString, !0, preFn, counter, !1);
        if (inner.hasWork) {
          hasWork = !0, bodyStmts.push(`if (${slot} !== null) {`), bodyStmts.push(`	for (let ${j} = 0; ${j} < ${slot}.length; ++${j}) {`);
          for (let s of inner.bodyStmts) bodyStmts.push(`		${s}`);
          bodyStmts.push(`		${slot}[${j}] = ${inner.literal};`), bodyStmts.push("	}"), bodyStmts.push("}");
        } else preFn.splice(savedPreFnLen, 1);
      } else {
        let inner = makeJitRqbMapperInner(innerSelection, slot, nestedSelVar, !1, parseJsonIfString, !0, preFn, counter, !1);
        if (inner.hasWork) {
          hasWork = !0, bodyStmts.push(`if (${slot} !== null) {`);
          for (let s of inner.bodyStmts) bodyStmts.push(`	${s}`);
          bodyStmts.push(`	${slot} = ${inner.literal};`), bodyStmts.push("}");
        } else preFn.splice(savedPreFnLen, 1);
      }
      literalEntries.push(`${keyStr}: ${slot}`);
      continue;
    }
    let decoderExpr = "", destructure = "", bypassCodecs = !1;
    switch (fieldType) {
      case "Column":
        if (useJsonMappers && field.mapFromJsonValue) {
          bypassCodecs = !0;
          let id = counter.n++;
          destructure = `field: dec${id}`, decoderExpr = `dec${id}.mapFromJsonValue`;
        } else if (!field.mapFromDriverValue.isNoop) {
          let id = counter.n++;
          destructure = `field: dec${id}`, decoderExpr = `dec${id}.mapFromDriverValue`;
        }
        break;
      case "SQL":
        if (useJsonMappers && field.decoder.mapFromJsonValue) {
          bypassCodecs = !0;
          let id = counter.n++;
          destructure = `field: { decoder: dec${id} }`, decoderExpr = `dec${id}.mapFromJsonValue`;
        } else if (!field.decoder.mapFromDriverValue.isNoop) {
          let id = counter.n++;
          destructure = `field: { decoder: dec${id} }`, decoderExpr = `dec${id}.mapFromDriverValue`;
        }
        break;
      case "SQL.Aliased":
        if (useJsonMappers && field.sql.decoder.mapFromJsonValue) {
          bypassCodecs = !0;
          let id = counter.n++;
          destructure = `field: { sql: { decoder: dec${id} } }`, decoderExpr = `dec${id}.mapFromJsonValue`;
        } else if (!field.sql.decoder.mapFromDriverValue.isNoop) {
          let id = counter.n++;
          destructure = `field: { sql: { decoder: dec${id} } }`, decoderExpr = `dec${id}.mapFromDriverValue`;
        }
        break;
      case "Subquery":
        if (useJsonMappers && subqueryDecoder?.mapFromJsonValue) {
          bypassCodecs = !0;
          let id = counter.n++;
          destructure = `subqueryDecoder: dec${id}`, decoderExpr = `dec${id}.mapFromJsonValue`;
        } else if (subqueryDecoder && !subqueryDecoder.mapFromDriverValue.isNoop) {
          let id = counter.n++;
          destructure = `subqueryDecoder: dec${id}`, decoderExpr = `dec${id}.mapFromDriverValue`;
        }
        break;
      case "Nested":
        break;
      default: {
        let sqlExpr = field.getSQL();
        if (useJsonMappers && sqlExpr.decoder.mapFromJsonValue) {
          bypassCodecs = !0;
          let id = counter.n++;
          preFn.push(`const dec${id} = ${sel}.field.getSQL().decoder;`), decoderExpr = `dec${id}.mapFromJsonValue`;
        } else if (!sqlExpr.decoder.mapFromDriverValue.isNoop) {
          let id = counter.n++;
          preFn.push(`const dec${id} = ${sel}.field.getSQL().decoder;`), decoderExpr = `dec${id}.mapFromDriverValue`;
        }
      }
    }
    let codecVar = "";
    if (!bypassCodecs && codec && (codecVar = `codec${counter.n++}`), destructure || codecVar) {
      let parts = [];
      destructure && parts.push(destructure), codecVar && parts.push(`codec: ${codecVar}`), preFn.push(`const { ${parts.join(", ")} } = ${sel};`);
    }
    if (decoderExpr || codecVar) {
      hasWork = !0;
      let decoded = slot;
      codecVar && (decoded = `${codecVar}(${decoded}, ${arrayDimensions})`), decoderExpr && (decoded = `${decoderExpr}(${decoded})`), literalEntries.push(`${keyStr}: ${slot} === null ? null : ${decoded}`);
    } else literalEntries.push(`${keyStr}: ${slot}`);
  }
  return {
    bodyStmts,
    literal: `{ ${literalEntries.join(", ")} }`,
    hasWork
  };
}
function makeJitRqbMapper({ selection, isFirst, parseJson, parseJsonIfString, rootJsonMappers, arrayModeRoot }) {
  let preFn = [], inner = makeJitRqbMapperInner(selection, "row", "selection", parseJson, parseJsonIfString, arrayModeRoot ? !1 : rootJsonMappers, preFn, { n: 0 }, !!arrayModeRoot), lines = [];
  lines.push(`	"use strict";
	const { selection } = this;`);
  for (let p of preFn) lines.push(`	${p}`);
  if (arrayModeRoot)
    if (isFirst) {
      lines.push("	const row = rows[0];"), lines.push("	if (!row) return undefined;");
      for (let s of inner.bodyStmts) lines.push(`	${s}`);
      lines.push(`	return ${inner.literal};`);
    } else {
      lines.push("	const { length } = rows;"), lines.push("	const mapped = new Array(length);"), lines.push("	for (let i = 0; i < length; ++i) {"), lines.push("		const row = rows[i];");
      for (let s of inner.bodyStmts) lines.push(`		${s}`);
      lines.push(`		mapped[i] = ${inner.literal};`), lines.push("	}"), lines.push("	return mapped;");
    }
  else if (!inner.hasWork) lines.push(isFirst ? "	return rows[0];" : "	return rows;");
  else if (isFirst) {
    lines.push("	const row = rows[0];"), lines.push("	if (!row) return undefined;");
    for (let s of inner.bodyStmts) lines.push(`	${s}`);
    lines.push(`	rows[0] = ${inner.literal};`), lines.push("	return rows[0];");
  } else {
    lines.push("	for (let i = 0; i < rows.length; ++i) {"), lines.push("		const row = rows[i];");
    for (let s of inner.bodyStmts) lines.push(`		${s}`);
    lines.push(`		rows[i] = ${inner.literal};`), lines.push("	}"), lines.push("	return rows;");
  }
  lines.push("	//# sourceURL=drizzle:jit-relational-query-mapper");
  let compiled = lines.join(`
`);
  return Object.assign(new FnConstructor("rows", compiled).bind({ selection }), { body: `function jitRqbMapper (rows) {
${compiled}
}` });
}
var RelationsBuilderTable = class {
  static [entityKind] = "RelationsBuilderTable";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  _;
  constructor(table, name) {
    this._ = {
      name,
      table
    };
  }
}, RelationsBuilderColumn = class {
  static [entityKind] = "RelationsBuilderColumn";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  _;
  constructor(column, tableName, key) {
    this._ = {
      tableName,
      column,
      key
    };
  }
  through(column) {
    return new RelationsBuilderJunctionColumn(this._.column, this._.tableName, this._.key, column);
  }
}, RelationsBuilderJunctionColumn = class {
  static [entityKind] = "RelationsBuilderColumn";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  _;
  constructor(column, tableName, key, through) {
    this._ = {
      tableName,
      column,
      through,
      key
    };
  }
}, RelationsHelperStatic = class {
  static [entityKind] = "RelationsHelperStatic";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(tables) {
    let one = {}, many = {};
    for (let [tableName, table] of Object.entries(tables))
      one[tableName] = (config) => new One(tables, table, tableName, config), many[tableName] = (config) => new Many(tables, table, tableName, config);
    this.one = one, this.many = many;
  }
  one;
  many;
  /** @internal - to be reworked */
  aggs = { count() {
    return new Count();
  } };
};
function fieldSelectionToSQL(table, target) {
  let field = table[TableColumns][target], kind = chunkKindOf(field);
  return isChunk(field, kind, chunkKinds.column) ? field : new SQL([
    table,
    commonStringChunks["."],
    sql.identifier(isChunk(field, kind, chunkKinds.aliased) ? field.fieldAlias : target)
  ]);
}
var ConditionsCollector = class {
  chunks;
  separator;
  static [entityKind] = "ConditionsCollector";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  start;
  count = 0;
  mark = 0;
  conditionStart = 0;
  constructor(chunks, separator) {
    this.chunks = chunks, this.separator = separator, this.start = chunks.length, chunks.push(void 0);
  }
  /** Must be called before pushing a condition's chunks */
  open() {
    this.mark = this.chunks.length, this.count && this.chunks.push(this.separator), this.conditionStart = this.chunks.length;
  }
  /** Must be called after pushing a condition's chunks, drops the condition if nothing was pushed */
  close() {
    if (this.chunks.length === this.conditionStart) {
      this.chunks.length = this.mark;
      return;
    }
    ++this.count;
  }
  push(condition) {
    condition !== void 0 && (this.count && this.chunks.push(this.separator), this.chunks.push(condition), ++this.count);
  }
  pushChunks(condition) {
    if (condition?.length) {
      this.count && this.chunks.push(this.separator);
      for (let i = 0; i < condition.length; ++i) this.chunks.push(condition[i]);
      ++this.count;
    }
  }
  /** Returns whether any condition was collected, removes reserved chunk otherwise */
  finish() {
    return this.count ? (this.count > 1 && (this.chunks[this.start] = commonStringChunks["(("], this.chunks.push(commonStringChunks["))"])), !0) : (this.chunks.length = this.start, !1);
  }
};
function relationsFieldFilterToSQL(column, filter, collectTo = []) {
  if (filter === EmptyFilter) return;
  if (filter === void 0) throw new Error("Unexpected 'undefined' in filter value. Use 'EmptyFilter' if you want the filter field to be skipped.");
  if (typeof filter != "object" || is(filter, Placeholder))
    return collectTo.push(eq(column, filter)), collectTo;
  let entries = Object.entries(filter);
  if (!entries.length) return;
  let conditions = new ConditionsCollector(collectTo, commonStringChunks[") and ("]);
  for (let [target, value] of entries)
    if (value !== EmptyFilter) {
      if (value === void 0) throw new Error("Unexpected 'undefined' in filter value. Use 'EmptyFilter' if you want the filter field to be skipped.");
      switch (target) {
        case "NOT": {
          conditions.open();
          let notStart = collectTo.length;
          collectTo.push(commonStringChunks["not ("]), relationsFieldFilterToSQL(column, value, collectTo), collectTo.length === notStart + 1 ? collectTo.length = notStart : collectTo.push(commonStringChunks[")"]), conditions.close();
          continue;
        }
        case "OR":
        case "AND": {
          let subFilters = value;
          if (!subFilters.length) throw new Error(`Unexpected empty array in filters' '${target}' section. Omit field or use 'EmptyFilter' if you want filter to be skipped.`);
          conditions.open();
          let subConditions = new ConditionsCollector(collectTo, target === "OR" ? commonStringChunks[") or ("] : commonStringChunks[") and ("]);
          for (let subFilter of subFilters)
            subConditions.open(), relationsFieldFilterToSQL(column, subFilter, collectTo), subConditions.close();
          subConditions.finish(), conditions.close();
          continue;
        }
        case "isNotNull":
        case "isNull":
          if (!value) continue;
          conditions.push(operators[target](column));
          continue;
        case "in":
          conditions.push(operators.inArray(column, value));
          continue;
        case "notIn":
          conditions.push(operators.notInArray(column, value));
          continue;
        default:
          conditions.push(operators[target](column, value));
          continue;
      }
    }
  return conditions.finish() ? collectTo : void 0;
}
function relationsFilterToSQL(table, filter, tableRelations = {}, tablesRelations = {}, withSubqueries, depth = 0, collectTo = []) {
  if (filter === EmptyFilter) return {
    sql: void 0,
    hasRelationFilters: !1
  };
  if (filter === void 0) throw new Error("Unexpected 'undefined' in filter value. Use 'EmptyFilter' if you want the filter field to be skipped.");
  let entries = Object.entries(filter);
  if (!entries.length) return {
    sql: void 0,
    hasRelationFilters: !1
  };
  let conditions = new ConditionsCollector(collectTo, commonStringChunks[") and ("]), hasRelationFilters = !1, buildNested = (subFilter) => {
    relationsFilterToSQL(table, subFilter, tableRelations, tablesRelations, withSubqueries, depth, collectTo).hasRelationFilters && (hasRelationFilters = !0);
  };
  for (let [target, value] of entries)
    if (value !== EmptyFilter) {
      if (value === void 0) throw new Error("Unexpected 'undefined' in filter value. Use 'EmptyFilter' if you want the filter field to be skipped.");
      switch (target) {
        case "RAW": {
          let processed = typeof value == "function" ? value(table, operators) : value.getSQL();
          if (processed === EmptyFilter) continue;
          conditions.push(processed), hasRelationFilters = !0;
          continue;
        }
        case "OR":
        case "AND": {
          let subFilters = value;
          if (!subFilters.length) throw new Error(`Unexpected empty array in filters' '${target}' section. Omit field or use 'EmptyFilter' if you want filter to be skipped.`);
          conditions.open();
          let subConditions = new ConditionsCollector(collectTo, target === "OR" ? commonStringChunks[") or ("] : commonStringChunks[") and ("]);
          for (let subFilter of subFilters)
            subConditions.open(), buildNested(subFilter), subConditions.close();
          subConditions.finish(), conditions.close();
          continue;
        }
        case "NOT": {
          conditions.open();
          let notStart = collectTo.length;
          collectTo.push(commonStringChunks["not ("]), buildNested(value), collectTo.length === notStart + 1 ? collectTo.length = notStart : collectTo.push(commonStringChunks[")"]), conditions.close();
          continue;
        }
        default: {
          if (Object.prototype.hasOwnProperty.call(table[TableColumns], target) && table[TableColumns][target]) {
            conditions.open(), relationsFieldFilterToSQL(fieldSelectionToSQL(table, target), value, collectTo), conditions.close();
            continue;
          }
          let relation = Object.prototype.hasOwnProperty.call(tableRelations, target) ? tableRelations[target] : void 0;
          if (!relation) throw new DrizzleError({ message: `Unknown relational filter field: "${target}"` });
          withSubqueries && (collectSubquery(withSubqueries, relation.targetTable), collectSubquery(withSubqueries, relation.throughTable));
          let targetTable = aliasedTable(relation.targetTable, `f${depth}`), throughTable = relation.throughTable ? aliasedTable(relation.throughTable, `ft${depth}`) : void 0, targetConfig = tablesRelations[relation.targetTableName], isExistsOnly = typeof value == "boolean";
          conditions.open();
          let conditionStart = collectTo.length;
          collectTo.push(value ? commonStringChunks["exists (select * from "] : commonStringChunks["not exists (select * from "]), getTableAsAliasSQL(targetTable, collectTo), throughTable && (collectTo.push(commonStringChunks[" inner join "]), getTableAsAliasSQL(throughTable, collectTo), collectTo.push(commonStringChunks[" on "]));
          let { filter: relationFilter } = relationToSQL(relation, table, targetTable, throughTable, [], collectTo);
          collectTo.push(commonStringChunks[" where "]);
          let where = new ConditionsCollector(collectTo, commonStringChunks[") and ("]);
          if (where.pushChunks(relationFilter), !isExistsOnly) {
            where.open();
            let subfilter = relationsFilterToSQL(targetTable, value, targetConfig.relations, tablesRelations, withSubqueries, depth + 1, collectTo);
            if (where.close(), !subfilter.sql) {
              collectTo.length = conditionStart, conditions.close();
              continue;
            }
          }
          where.finish(), collectTo.push(commonStringChunks[")"]), conditions.close(), hasRelationFilters = !0;
        }
      }
    }
  return {
    sql: conditions.finish() ? collectTo : void 0,
    hasRelationFilters
  };
}
var relationsOrderAggregates = /* @__PURE__ */ new Set([
  "min",
  "max",
  "count",
  "avg",
  "first"
]);
function parseRelationsOrderValue(value, path) {
  if (typeof value != "string") throw new DrizzleError({ message: `Invalid order "${path}": expected a string, got ${value === null ? "null" : typeof value}` });
  let parts = value.split("("), direction = parts[0];
  if (direction !== "asc" && direction !== "desc") throw new DrizzleError({ message: `Invalid order "${path}": unknown direction "${direction}" in "${value}", expected "asc" or "desc"` });
  if (parts.length === 1) return { direction };
  if (parts.length > 2 || !parts[1].endsWith(")")) throw new DrizzleError({ message: `Invalid order "${path}": malformed value "${value}", expected "${direction}" or "${direction}(<aggregate>)"` });
  let aggregate = parts[1].slice(0, -1);
  if (!relationsOrderAggregates.has(aggregate)) throw new DrizzleError({ message: `Invalid order "${path}": unknown aggregate "${aggregate}" in "${value}", expected one of: ${[...relationsOrderAggregates].join(", ")}` });
  return {
    direction,
    aggregate
  };
}
function relationsOrderEntriesToSQL(table, orders, tableRelations, tablesRelations, withSubqueries, singleRowLimit, source, collectTo, start = collectTo.length) {
  for (let [target, value] of Object.entries(orders)) {
    if (!value) continue;
    let path = source ? `${source.path}.${target}` : target;
    if (Object.prototype.hasOwnProperty.call(table[TableColumns], target) && table[TableColumns][target]) {
      let { direction, aggregate } = parseRelationsOrderValue(value, path);
      if (!!aggregate != !!source?.isAggregated) throw new DrizzleError({ message: `Invalid order "${path}": expected ${source?.isAggregated ? '"asc(<aggregate>)" or "desc(<aggregate>)", with aggregate being one of: min, max, count, avg, first' : '"asc" or "desc"'}, got "${value}"` });
      let column = fieldSelectionToSQL(table, target);
      if (collectTo.length > start && collectTo.push(commonStringChunks[", "]), !source) {
        collectTo.push(column, direction === "asc" ? commonStringChunks[" asc"] : commonStringChunks[" desc"]);
        continue;
      }
      let isSingleRowLimited = !aggregate || aggregate === "first";
      collectTo.push(commonStringChunks["(select "]), isSingleRowLimited ? (singleRowLimit === "top" && collectTo.push(commonStringChunks["top(1) "]), collectTo.push(column)) : collectTo.push(commonStringChunks[`${aggregate}(`], column, commonStringChunks[")"]), collectTo.push(commonStringChunks[" from "]);
      for (let i = 0; i < source.from.length; ++i) collectTo.push(source.from[i]);
      let whereStart = collectTo.length;
      collectTo.push(commonStringChunks[" where "]);
      let where = new ConditionsCollector(collectTo, commonStringChunks[") and ("]);
      for (let i = 0; i < source.filters.length; ++i) where.pushChunks(source.filters[i]);
      where.finish() || (collectTo.length = whereStart), isSingleRowLimited && singleRowLimit === "limit" && collectTo.push(commonStringChunks[" limit 1"]), collectTo.push(commonStringChunks[")"], direction === "asc" ? commonStringChunks[" asc"] : commonStringChunks[" desc"]);
      continue;
    }
    let relation = Object.prototype.hasOwnProperty.call(tableRelations, target) ? tableRelations[target] : void 0;
    if (!relation) throw new DrizzleError({ message: `Unknown relational order field: "${path}"` });
    let count = relation.relationType === "many" && typeof value == "string" ? parseRelationsOrderValue(value, path) : void 0, countDirection = count?.aggregate === "count" ? count.direction : void 0;
    if (typeof value != "object" && !countDirection) throw new DrizzleError({ message: `Invalid order "${path}": expected an object with fields of relation to order by${relation.relationType === "many" ? ', "asc(count)" or "desc(count)"' : ""}, got "${value}"` });
    withSubqueries && (collectSubquery(withSubqueries, relation.targetTable), collectSubquery(withSubqueries, relation.throughTable));
    let depth = source?.depth ?? 0, targetTable = aliasedTable(relation.targetTable, `o${depth}`), throughTable = relation.throughTable ? aliasedTable(relation.throughTable, `ot${depth}`) : void 0, from = source ? [...source.from, commonStringChunks[" cross join "]] : [];
    getTableAsAliasSQL(targetTable, from), throughTable && (from.push(commonStringChunks[" inner join "]), getTableAsAliasSQL(throughTable, from), from.push(commonStringChunks[" on "]));
    let { filter } = relationToSQL(relation, table, targetTable, throughTable, [], from), filters = source ? [...source.filters, filter] : [filter];
    if (typeof value != "object") {
      collectTo.length > start && collectTo.push(commonStringChunks[", "]), collectTo.push(commonStringChunks["(select count(*) from "]);
      for (let i = 0; i < from.length; ++i) collectTo.push(from[i]);
      let whereStart = collectTo.length;
      collectTo.push(commonStringChunks[" where "]);
      let where = new ConditionsCollector(collectTo, commonStringChunks[") and ("]);
      for (let i = 0; i < filters.length; ++i) where.pushChunks(filters[i]);
      where.finish() || (collectTo.length = whereStart), collectTo.push(commonStringChunks[")"], countDirection === "asc" ? commonStringChunks[" asc"] : commonStringChunks[" desc"]);
      continue;
    }
    relationsOrderEntriesToSQL(targetTable, value, tablesRelations[relation.targetTableName]?.relations ?? {}, tablesRelations, withSubqueries, singleRowLimit, {
      from,
      filters,
      isAggregated: !!source?.isAggregated || relation.relationType === "many",
      depth: depth + 1,
      path
    }, collectTo, start);
  }
  return collectTo;
}
function relationsOrderToSQL(table, orders, tableRelations = {}, tablesRelations = {}, withSubqueries, singleRowLimit = "limit", collectTo = []) {
  let start = collectTo.length;
  if (typeof orders == "function") {
    let data = orders(table, orderByOperators);
    if (!data) return;
    let kind = chunkKindOf(data);
    if (isChunk(data, kind, chunkKinds.sql)) collectTo.push(data);
    else if (Array.isArray(data)) for (let i = 0; i < data.length; ++i) {
      i && collectTo.push(commonStringChunks[", "]);
      let item = data[i];
      collectTo.push(item), chunkKindOf(item) !== chunkKinds.sql && collectTo.push(commonStringChunks[" asc"]);
    }
    else isChunk(data, kind, chunkKinds.column) && collectTo.push(data, commonStringChunks[" asc"]);
    return collectTo.length > start ? collectTo : void 0;
  }
  return relationsOrderEntriesToSQL(table, orders, tableRelations, tablesRelations, withSubqueries, singleRowLimit, void 0, collectTo, start), collectTo.length > start ? collectTo : void 0;
}
function relationExtrasToSQL(table, extras, codecs, inJson, collectTo = []) {
  let start = collectTo.length, selection = [];
  for (let [key, field] of Object.entries(extras)) {
    let extra = typeof field == "function" ? field(table, { sql: operators.sql }) : field;
    if (!extra) continue;
    let subq = extra.getSQL(), column = codecs ? getColumnFromDecoder(subq) : void 0, query = column && inJson && !column.jsonSelectIdentifier ? new SQL([
      codecs.apply(column, "castInJson", new SQL([
        commonStringChunks["("],
        subq,
        commonStringChunks[")"]
      ])),
      commonStringChunks[" as "],
      sql.identifier(key)
    ]) : new SQL([
      commonStringChunks["("],
      subq,
      commonStringChunks[") as "],
      sql.identifier(key)
    ]);
    query.decoder = subq.decoder, collectTo.length > start && collectTo.push(commonStringChunks[", "]), collectTo.push(query), selection.push(column && (!inJson || !column.mapFromJsonValue) ? {
      key,
      field: query,
      fieldType: "SQL",
      codec: codecs.get(column, inJson ? "normalizeInJson" : "normalize"),
      arrayDimensions: column.dimensions
    } : {
      key,
      field: query,
      fieldType: "SQL"
    });
  }
  return {
    sql: collectTo.length > start ? collectTo : void 0,
    selection
  };
}
function relationFieldIdentifier({ _: { column, key } }) {
  let kind = chunkKindOf(column);
  return sql.identifier(isChunk(column, kind, chunkKinds.column) ? column.name : isChunk(column, kind, chunkKinds.aliased) ? column.fieldAlias : key);
}
function collectRelationFieldsEquality(conditions, collectTo, leftTable, leftField, rightTable, rightField) {
  conditions.open(), collectTo.push(leftTable, commonStringChunks["."], relationFieldIdentifier(leftField), commonStringChunks[" = "], rightTable, commonStringChunks["."], relationFieldIdentifier(rightField)), conditions.close();
}
function relationToSQL(relation, sourceTable, targetTable, throughTable, filterTo = [], joinConditionTo = []) {
  let whereTable = relation.isFilterReversed ? sourceTable : targetTable, sourceRef = sourceTable[Qualifier], targetRef = targetTable[Qualifier], throughRef = throughTable?.[Qualifier], filter = new ConditionsCollector(filterTo, commonStringChunks[") and ("]);
  if (relation.through) {
    let { sourceColumns: sourceColumns2, targetColumns: targetColumns2, through: { source, target } } = relation;
    filter.open(), relationsFilterToSQL(whereTable, relation.where, {}, {}, void 0, 0, filterTo), filter.close();
    for (let i = 0; i < sourceColumns2.length; ++i) collectRelationFieldsEquality(filter, filterTo, sourceRef, sourceColumns2[i], throughRef, source[i]);
    filter.finish();
    let joinCondition = new ConditionsCollector(joinConditionTo, commonStringChunks[") and ("]);
    for (let i = 0; i < targetColumns2.length; ++i) collectRelationFieldsEquality(joinCondition, joinConditionTo, throughRef, target[i], targetRef, targetColumns2[i]);
    return joinCondition.finish(), {
      filter: filterTo,
      joinCondition: joinConditionTo
    };
  }
  let { sourceColumns, targetColumns } = relation;
  for (let i = 0; i < sourceColumns.length; ++i) collectRelationFieldsEquality(filter, filterTo, sourceRef, sourceColumns[i], targetRef, targetColumns[i]);
  return filter.open(), relationsFilterToSQL(whereTable, relation.where, {}, {}, void 0, 0, filterTo), filter.close(), filter.finish(), { filter: filterTo };
}
function relationalQueryWhereToSQL(table, params, tableRelations, tablesRelations, withSubqueries, relationWhere, collectTo = []) {
  let conditions = new ConditionsCollector(collectTo, commonStringChunks[") and ("]), hasRelationFilters = !1;
  return params && "where" in params && (conditions.open(), hasRelationFilters = relationsFilterToSQL(table, params.where, tableRelations, tablesRelations, withSubqueries, 0, collectTo).hasRelationFilters, conditions.close()), conditions.pushChunks(relationWhere), {
    sql: conditions.finish() ? collectTo : void 0,
    hasRelationFilters
  };
}
function collectRqbFieldSelection(collectTo, tableRef, name, key, codecs, decoderColumn, inJson) {
  decoderColumn && inJson ? collectTo.push(codecs.apply(decoderColumn, "castInJson", new SQL([
    tableRef,
    commonStringChunks["."],
    sql.identifier(name)
  ]))) : collectTo.push(tableRef, commonStringChunks["."], sql.identifier(name)), collectTo.push(commonStringChunks[" as "], sql.identifier(key));
}
function buildRqbColumn(tableRef, field, key, inJson, selection, tableTsName, codecs, collectTo) {
  let decoderColumn, subqueryDecoder, fieldType, kind = chunkKindOf(field);
  if (isChunk(field, kind, chunkKinds.column)) {
    decoderColumn = field, fieldType = "Column";
    let { jsonSelectIdentifier, dimensions } = field, cast = inJson && jsonSelectIdentifier ? void 0 : inJson ? codecs.codecsOf(field).castInJson : void 0;
    if (cast || inJson && jsonSelectIdentifier) {
      let name = new SQL([
        tableRef,
        commonStringChunks["."],
        sql.identifier(field.name)
      ]), casted = cast ? cast(name, dimensions) : jsonSelectIdentifier.call(field, name, sql, dimensions);
      collectTo.push(casted, commonStringChunks[" as "], sql.identifier(key));
    } else collectTo.push(tableRef, commonStringChunks["."], sql.identifier(field.name), commonStringChunks[" as "], sql.identifier(key));
  } else if (isChunk(field, kind, chunkKinds.sql))
    decoderColumn = getColumnFromDecoder(field), fieldType = "SQL", collectRqbFieldSelection(collectTo, tableRef, key, key, codecs, decoderColumn, inJson);
  else if (isChunk(field, kind, chunkKinds.aliased))
    decoderColumn = getColumnFromDecoder(field), fieldType = "SQL.Aliased", collectRqbFieldSelection(collectTo, tableRef, field.fieldAlias, key, codecs, decoderColumn, inJson);
  else if (isChunk(field, kind, chunkKinds.subquery)) {
    let innerField = Object.values(field._.selectedFields)[0], innerKind = chunkKindOf(innerField);
    isChunk(innerField, innerKind, chunkKinds.column) ? (decoderColumn = innerField, subqueryDecoder = innerField) : isChunk(innerField, innerKind, chunkKinds.aliased) ? (decoderColumn = getColumnFromDecoder(innerField), subqueryDecoder = innerField.sql.decoder) : isChunk(innerField, innerKind, chunkKinds.sql) && (decoderColumn = getColumnFromDecoder(innerField), subqueryDecoder = innerField.decoder), fieldType = "Subquery", collectRqbFieldSelection(collectTo, tableRef, field._.alias, key, codecs, decoderColumn, inJson);
  } else if (isSQLWrapper(field))
    decoderColumn = getColumnFromDecoder(field), fieldType = "SQLWrapper", collectRqbFieldSelection(collectTo, tableRef, key, key, codecs, decoderColumn, inJson);
  else throw new DrizzleError({ message: field === void 0 ? `Unknown column: "${tableTsName}"."${key}"` : "Views and subqueries with nested selections are not supported by the relational query builder" });
  selection.push(decoderColumn ? {
    key,
    field,
    fieldType,
    subqueryDecoder,
    codec: !inJson || !decoderColumn.mapFromJsonValue ? codecs.get(decoderColumn, inJson ? "normalizeInJson" : "normalize") : void 0,
    arrayDimensions: decoderColumn.dimensions
  } : {
    key,
    field,
    fieldType,
    subqueryDecoder
  });
}
function buildRqbColumns(tableRef, columns, selection, inJson, tableTsName, codecs, collectTo, columnsConfig) {
  let start = collectTo.length;
  if (!columnsConfig) {
    for (let k of Object.keys(columns))
      collectTo.length > start && collectTo.push(commonStringChunks[", "]), buildRqbColumn(tableRef, columns[k], k, inJson, selection, tableTsName, codecs, collectTo);
    return !0;
  }
  let colSelectionMode;
  for (let k of Object.keys(columnsConfig)) {
    let v = columnsConfig[k];
    v !== void 0 && (colSelectionMode = colSelectionMode || v, v && (collectTo.length > start && collectTo.push(commonStringChunks[", "]), buildRqbColumn(tableRef, columns[k], k, inJson, selection, tableTsName, codecs, collectTo)));
  }
  if (colSelectionMode === !1) for (let k of Object.keys(columns))
    columnsConfig[k] !== !1 && (collectTo.length > start && collectTo.push(commonStringChunks[", "]), buildRqbColumn(tableRef, columns[k], k, inJson, selection, tableTsName, codecs, collectTo));
  return collectTo.length > start;
}
function collectSubquery(collector, entity) {
  if (!isChunk(entity, chunkKindOf(entity), chunkKinds.subquery)) return;
  let name = entity._.alias, existing = collector.subqueries.get(name);
  if (existing && existing._.sql !== entity._.sql) throw new DrizzleError({ message: `Different subqueries with the same alias "${name}" are used in a single relational query - make sure every subquery in schema has a unique alias` });
  collector.subqueries.set(name, entity);
}
function getTableAsAliasSQL(table, collectTo = []) {
  if (!table[IsAlias])
    return collectTo.push(table), collectTo;
  let schema = table[TableSchema];
  return schema && collectTo.push(sql.identifier(schema), commonStringChunks["."]), collectTo.push(sql.identifier(table[OriginalName]), commonStringChunks[" as "], table[Qualifier]), collectTo;
}
var EmptyFilter = /* @__PURE__ */ Symbol.for("drizzle:EmptyFilter");

// quick-start/node_modules/drizzle-orm/column-builder.js
var ColumnBuilder = class {
  static [entityKind] = "ColumnBuilder";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  config;
  constructor(name, dataType, columnType) {
    this.config = {
      name,
      keyAsName: name === "",
      notNull: !1,
      default: void 0,
      hasDefault: !1,
      primaryKey: !1,
      isUnique: !1,
      uniqueName: void 0,
      uniqueType: void 0,
      dataType,
      columnType,
      generated: void 0
    };
  }
  /**
  * Changes the data type of the column. Commonly used with `json` columns. Also, useful for branded types.
  *
  * @example
  * ```ts
  * const users = pgTable('users', {
  * 	id: integer('id').$type<UserId>().primaryKey(),
  * 	details: json('details').$type<UserDetails>().notNull(),
  * });
  * ```
  */
  $type() {
    return this;
  }
  /**
  * Adds a `not null` clause to the column definition.
  *
  * Affects the `select` model of the table - columns *without* `not null` will be nullable on select.
  */
  notNull() {
    return this.config.notNull = !0, this;
  }
  /**
  * Adds a `default <value>` clause to the column definition.
  *
  * Affects the `insert` model of the table - columns *with* `default` are optional on insert.
  *
  * If you need to set a dynamic default value, use {@link $defaultFn} instead.
  */
  default(value) {
    return this.config.default = value, this.config.hasDefault = !0, this;
  }
  /**
  * Adds a dynamic default value to the column.
  * The function will be called when the row is inserted, and the returned value will be used as the column value.
  *
  * **Note:** This value does not affect the `drizzle-kit` behavior, it is only used at runtime in `drizzle-orm`.
  */
  $defaultFn(fn) {
    return this.config.defaultFn = fn, this.config.hasDefault = !0, this;
  }
  /**
  * Alias for {@link $defaultFn}.
  */
  $default(fn) {
    return this.$defaultFn(fn);
  }
  /**
  * Adds a dynamic update value to the column.
  * The function will be called when the row is updated, and the returned value will be used as the column value if none is provided.
  * If no `default` (or `$defaultFn`) value is provided, the function will be called when the row is inserted as well, and the returned value will be used as the column value.
  *
  * **Note:** This value does not affect the `drizzle-kit` behavior, it is only used at runtime in `drizzle-orm`.
  */
  $onUpdateFn(fn) {
    return this.config.onUpdateFn = fn, this.config.hasDefault = !0, this;
  }
  /**
  * Alias for {@link $onUpdateFn}.
  */
  $onUpdate(fn) {
    return this.$onUpdateFn(fn);
  }
  /**
  * Adds a `primary key` clause to the column definition. This implicitly makes the column `not null`.
  *
  * In SQLite, `integer primary key` implicitly makes the column auto-incrementing.
  */
  primaryKey() {
    return this.config.primaryKey = !0, this.config.notNull = !0, this;
  }
  /** @internal Sets the name of the column to the key within the table definition if a name was not given. */
  setName(name, casingFn) {
    this.config.name === "" && (this.config.name = casingFn(name));
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/foreign-keys.js
var ForeignKeyBuilder = class {
  static [entityKind] = "SQLiteForeignKeyBuilder";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  reference;
  /** @internal */
  _onUpdate;
  /** @internal */
  _onDelete;
  constructor(config, actions) {
    this.reference = () => {
      let { name, columns, foreignColumns } = config();
      return {
        name,
        columns,
        foreignTable: foreignColumns[0].table,
        foreignColumns
      };
    }, actions && (this._onUpdate = actions.onUpdate, this._onDelete = actions.onDelete);
  }
  onUpdate(action) {
    return this._onUpdate = action, this;
  }
  onDelete(action) {
    return this._onDelete = action, this;
  }
  /** @internal */
  build(table) {
    return new ForeignKey(table, this);
  }
}, ForeignKey = class {
  table;
  static [entityKind] = "SQLiteForeignKey";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  reference;
  onUpdate;
  onDelete;
  constructor(table, builder) {
    this.table = table, this.reference = builder.reference, this.onUpdate = builder._onUpdate, this.onDelete = builder._onDelete;
  }
  getName() {
    let { name, columns, foreignColumns } = this.reference(), columnNames = columns.map((column) => column.name), foreignColumnNames = foreignColumns.map((column) => column.name), chunks = [
      this.table[TableName],
      ...columnNames,
      foreignColumns[0].table[TableName],
      ...foreignColumnNames
    ];
    return name ?? `${chunks.join("_")}_fk`;
  }
  isNameExplicit() {
    return !!this.reference().name;
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/columns/common.js
var SQLiteColumnBuilder = class extends ColumnBuilder {
  static [entityKind] = "SQLiteColumnBuilder";
  foreignKeyConfigs = [];
  references(ref, actions = {}) {
    return this.foreignKeyConfigs.push({
      ref,
      actions
    }), this;
  }
  unique(name) {
    return this.config.isUnique = !0, this.config.uniqueName = name, this;
  }
  generatedAlwaysAs(as, config) {
    return this.config.generated = {
      as,
      type: "always",
      mode: config?.mode ?? "virtual"
    }, this;
  }
  /** @internal */
  buildForeignKeys(column, table) {
    return this.foreignKeyConfigs.map(({ ref, actions }) => ((ref2, actions2) => {
      let builder = new ForeignKeyBuilder(() => {
        let foreignColumn = ref2();
        return {
          columns: [column],
          foreignColumns: [foreignColumn]
        };
      });
      return actions2.onUpdate && builder.onUpdate(actions2.onUpdate), actions2.onDelete && builder.onDelete(actions2.onDelete), builder.build(table);
    })(ref, actions));
  }
}, SQLiteColumn = class extends Column {
  static [entityKind] = "SQLiteColumn";
  /** @internal */
  table;
  constructor(table, config) {
    super(table, config), this.table = table;
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/columns/blob.js
var SQLiteBigIntBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteBigIntBuilder";
  constructor(name) {
    super(name, "bigint int64", "SQLiteBigInt");
  }
  /** @internal */
  build(table) {
    return new SQLiteBigInt(table, this.config);
  }
}, SQLiteBigInt = class extends SQLiteColumn {
  static [entityKind] = "SQLiteBigInt";
  /** @internal */
  codec = "blob:bigint";
  getSQLType() {
    return "blob";
  }
  mapToDriverValue = (value) => bytesFromUtf8(value.toString());
}, SQLiteBlobJsonBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteBlobJsonBuilder";
  constructor(name) {
    super(name, "object json", "SQLiteBlobJson");
  }
  /** @internal */
  build(table) {
    return new SQLiteBlobJson(table, this.config);
  }
}, SQLiteBlobJson = class extends SQLiteColumn {
  static [entityKind] = "SQLiteBlobJson";
  /** @internal */
  codec = "blob:json";
  getSQLType() {
    return "blob";
  }
  mapToDriverValue = (value) => bytesFromUtf8(JSON.stringify(value));
}, SQLiteBlobBufferBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteBlobBufferBuilder";
  constructor(name) {
    super(name, "object buffer", "SQLiteBlobBuffer");
  }
  /** @internal */
  build(table) {
    return new SQLiteBlobBuffer(table, this.config);
  }
}, SQLiteBlobBuffer = class extends SQLiteColumn {
  static [entityKind] = "SQLiteBlobBuffer";
  /** @internal */
  codec = "blob";
  getSQLType() {
    return "blob";
  }
};
function blob(a, b) {
  let { name, config } = getColumnNameAndConfig(a, b);
  return config?.mode === "bigint" ? new SQLiteBigIntBuilder(name) : config?.mode === "buffer" ? new SQLiteBlobBufferBuilder(name) : new SQLiteBlobJsonBuilder(name);
}

// quick-start/node_modules/drizzle-orm/sqlite-core/columns/custom.js
var SQLiteCustomColumnBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteCustomColumnBuilder";
  constructor(name, fieldConfig, customTypeParams) {
    super(name, "custom", "SQLiteCustomColumn"), this.config.fieldConfig = fieldConfig, this.config.customTypeParams = customTypeParams;
  }
  /** @internal */
  build(table) {
    return new SQLiteCustomColumn(table, this.config);
  }
}, SQLiteCustomColumn = class extends SQLiteColumn {
  static [entityKind] = "SQLiteCustomColumn";
  /** @internal */
  codec;
  sqlName;
  mapFromJsonValue;
  jsonSelectIdentifier;
  constructor(table, config) {
    super(table, config), this.sqlName = config.customTypeParams.dataType(config.fieldConfig), this.mapToDriverValue = config.customTypeParams.toDriver ?? this.mapToDriverValue, this.mapFromDriverValue = config.customTypeParams.fromDriver ?? this.mapFromDriverValue, this.mapFromJsonValue = config.customTypeParams.fromJson, this.jsonSelectIdentifier = config.customTypeParams.forJsonSelect;
    let cfgCodec = typeof config.customTypeParams.codec == "string" || typeof config.customTypeParams.codec > "u" ? config.customTypeParams.codec : config.customTypeParams.codec(config.fieldConfig);
    this.codec = typeof cfgCodec == "string" ? resolveSQLiteTypeAlias(cfgCodec) : void 0;
  }
  getSQLType() {
    return this.sqlName;
  }
};
function customType(customTypeParams) {
  return (a, b) => {
    let { name, config } = getColumnNameAndConfig(a, b);
    return new SQLiteCustomColumnBuilder(name, config, customTypeParams);
  };
}

// quick-start/node_modules/drizzle-orm/sqlite-core/columns/integer.js
var SQLiteBaseIntegerBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteBaseIntegerBuilder";
  constructor(name, dataType, columnType) {
    super(name, dataType, columnType), this.config.autoIncrement = !1;
  }
  primaryKey(config) {
    return config?.autoIncrement && (this.config.autoIncrement = !0), this.config.hasDefault = !0, super.primaryKey();
  }
}, SQLiteBaseInteger = class extends SQLiteColumn {
  static [entityKind] = "SQLiteBaseInteger";
  autoIncrement = this.config.autoIncrement;
  getSQLType() {
    return "integer";
  }
}, SQLiteIntegerBuilder = class extends SQLiteBaseIntegerBuilder {
  static [entityKind] = "SQLiteIntegerBuilder";
  constructor(name) {
    super(name, "number int53", "SQLiteInteger");
  }
  build(table) {
    return new SQLiteInteger(table, this.config);
  }
}, SQLiteInteger = class extends SQLiteBaseInteger {
  static [entityKind] = "SQLiteInteger";
  /** @internal */
  codec = "integer";
}, SQLiteTimestampBuilder = class extends SQLiteBaseIntegerBuilder {
  static [entityKind] = "SQLiteTimestampBuilder";
  constructor(name, mode) {
    super(name, "object date", "SQLiteTimestamp"), this.config.mode = mode;
  }
  /**
  * @deprecated Use `default()` with your own expression instead.
  *
  * Adds `DEFAULT (cast((julianday('now') - 2440587.5)*86400000 as integer))` to the column, which is the current epoch timestamp in milliseconds.
  */
  defaultNow() {
    return this.default(sql`(cast((julianday('now') - 2440587.5)*86400000 as integer))`);
  }
  build(table) {
    return new SQLiteTimestamp(table, this.config);
  }
}, SQLiteTimestamp = class extends SQLiteBaseInteger {
  static [entityKind] = "SQLiteTimestamp";
  /** @internal */
  codec = `integer:${this.config.mode}`;
  mode = this.config.mode;
  mapToDriverValue = (value) => {
    if (typeof value == "number") return value;
    let unix = value.getTime();
    return this.config.mode === "timestamp" ? Math.floor(unix / 1e3) : unix;
  };
}, SQLiteBooleanBuilder = class extends SQLiteBaseIntegerBuilder {
  static [entityKind] = "SQLiteBooleanBuilder";
  constructor(name, mode) {
    super(name, "boolean", "SQLiteBoolean"), this.config.mode = mode;
  }
  build(table) {
    return new SQLiteBoolean(table, this.config);
  }
}, SQLiteBoolean = class extends SQLiteBaseInteger {
  static [entityKind] = "SQLiteBoolean";
  /** @internal */
  codec = "integer:boolean";
  mode = this.config.mode;
  mapToDriverValue = (value) => value ? 1 : 0;
};
function integer(a, b) {
  let { name, config } = getColumnNameAndConfig(a, b);
  return config?.mode === "timestamp" || config?.mode === "timestamp_ms" ? new SQLiteTimestampBuilder(name, config.mode) : config?.mode === "boolean" ? new SQLiteBooleanBuilder(name, config.mode) : new SQLiteIntegerBuilder(name);
}

// quick-start/node_modules/drizzle-orm/sqlite-core/columns/numeric.js
var SQLiteNumericBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteNumericBuilder";
  constructor(name) {
    super(name, "string numeric", "SQLiteNumeric");
  }
  /** @internal */
  build(table) {
    return new SQLiteNumeric(table, this.config);
  }
}, SQLiteNumeric = class extends SQLiteColumn {
  static [entityKind] = "SQLiteNumeric";
  /** @internal */
  codec = "numeric";
  getSQLType() {
    return "numeric";
  }
}, SQLiteNumericNumberBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteNumericNumberBuilder";
  constructor(name) {
    super(name, "number", "SQLiteNumericNumber");
  }
  /** @internal */
  build(table) {
    return new SQLiteNumericNumber(table, this.config);
  }
}, SQLiteNumericNumber = class extends SQLiteColumn {
  static [entityKind] = "SQLiteNumericNumber";
  /** @internal */
  codec = "numeric:number";
  mapToDriverValue = String;
  getSQLType() {
    return "numeric";
  }
}, SQLiteNumericBigIntBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteNumericBigIntBuilder";
  constructor(name) {
    super(name, "bigint int64", "SQLiteNumericBigInt");
  }
  /** @internal */
  build(table) {
    return new SQLiteNumericBigInt(table, this.config);
  }
}, SQLiteNumericBigInt = class extends SQLiteColumn {
  static [entityKind] = "SQLiteNumericBigInt";
  /** @internal */
  codec = "numeric:bigint";
  mapToDriverValue = String;
  getSQLType() {
    return "numeric";
  }
};
function numeric(a, b) {
  let { name, config } = getColumnNameAndConfig(a, b), mode = config?.mode;
  return mode === "number" ? new SQLiteNumericNumberBuilder(name) : mode === "bigint" ? new SQLiteNumericBigIntBuilder(name) : new SQLiteNumericBuilder(name);
}

// quick-start/node_modules/drizzle-orm/sqlite-core/columns/real.js
var SQLiteRealBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteRealBuilder";
  constructor(name) {
    super(name, "number double", "SQLiteReal");
  }
  /** @internal */
  build(table) {
    return new SQLiteReal(table, this.config);
  }
}, SQLiteReal = class extends SQLiteColumn {
  static [entityKind] = "SQLiteReal";
  /** @internal */
  codec = "real";
  getSQLType() {
    return "real";
  }
};
function real(name) {
  return new SQLiteRealBuilder(name ?? "");
}

// quick-start/node_modules/drizzle-orm/sqlite-core/columns/text.js
var SQLiteTextBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteTextBuilder";
  constructor(name, config) {
    super(name, config.enum?.length ? "string enum" : "string", "SQLiteText"), this.config.enumValues = config.enum, this.config.length = config.length;
  }
  /** @internal */
  build(table) {
    return new SQLiteText(table, this.config);
  }
}, SQLiteText = class extends SQLiteColumn {
  static [entityKind] = "SQLiteText";
  /** @internal */
  codec = "text";
  enumValues = this.config.enumValues;
  constructor(table, config) {
    super(table, config);
  }
  getSQLType() {
    return `text${this.config.length ? `(${this.config.length})` : ""}`;
  }
}, SQLiteTextJsonBuilder = class extends SQLiteColumnBuilder {
  static [entityKind] = "SQLiteTextJsonBuilder";
  constructor(name) {
    super(name, "object json", "SQLiteTextJson");
  }
  /** @internal */
  build(table) {
    return new SQLiteTextJson(table, this.config);
  }
}, SQLiteTextJson = class extends SQLiteColumn {
  static [entityKind] = "SQLiteTextJson";
  /** @internal */
  codec = "text:json";
  getSQLType() {
    return "text";
  }
  mapToDriverValue = (value) => JSON.stringify(value);
};
function text(a, b = {}) {
  let { name, config } = getColumnNameAndConfig(a, b);
  return config.mode === "json" ? new SQLiteTextJsonBuilder(name) : new SQLiteTextBuilder(name, config);
}

// quick-start/node_modules/drizzle-orm/sqlite-core/columns/all.js
function getSQLiteColumnBuilders() {
  return {
    blob,
    customType,
    integer,
    numeric,
    real,
    text
  };
}

// quick-start/node_modules/drizzle-orm/casing.js
function toSnakeCase(input) {
  return (input.replace(/['\u2019]/g, "").match(/[\d\p{Ll}\p{Lo}]+|[\p{Lu}]+(?![\p{Ll}\p{Lo}])|[\p{Lu}][\d\p{Ll}\p{Lo}]+/gu) ?? []).map((word) => word.toLowerCase()).join("_");
}
function toCamelCase(input) {
  return (input.replace(/['\u2019]/g, "").match(/[\d\p{Ll}\p{Lo}]+|[\p{Lu}]+(?![\p{Ll}\p{Lo}])|[\p{Lu}][\d\p{Ll}\p{Lo}]+/gu) ?? []).reduce((acc, word, i) => acc + (i === 0 ? word.toLowerCase() : `${word[0].toUpperCase()}${word.slice(1)}`), "");
}
function getCasingFn(casing) {
  return casing === "snake_case" ? toSnakeCase : casing === "camelCase" ? toCamelCase : (name) => name;
}

// quick-start/node_modules/drizzle-orm/sqlite-core/table.js
var InlineForeignKeys = /* @__PURE__ */ Symbol.for("drizzle:SQLiteInlineForeignKeys"), SQLiteTable = class extends Table {
  static [entityKind] = "SQLiteTable";
  /** @internal */
  static Symbol = Object.assign({}, Table.Symbol, { InlineForeignKeys });
  /** @internal */
  [Table.Symbol.Columns];
  /** @internal */
  [InlineForeignKeys] = [];
  /** @internal */
  [Table.Symbol.ExtraConfigBuilder] = void 0;
};
function sqliteTableBase(name, columns, extraConfig, schema, casing, baseName = name) {
  let casingFn = getCasingFn(casing), rawTable = new SQLiteTable(name, schema, baseName), parsedColumns = typeof columns == "function" ? columns(getSQLiteColumnBuilders()) : columns, builtColumns = Object.fromEntries(Object.entries(parsedColumns).map(([name2, colBuilderBase]) => {
    let colBuilder = colBuilderBase;
    colBuilder.setName(name2, casingFn);
    let column = colBuilder.build(rawTable).postBuild();
    return rawTable[InlineForeignKeys].push(...colBuilder.buildForeignKeys(column, rawTable)), [name2, column];
  })), table = Object.assign(rawTable, builtColumns);
  return table[Table.Symbol.Columns] = builtColumns, table[Table.Symbol.ExtraConfigColumns] = builtColumns, extraConfig && (table[SQLiteTable.Symbol.ExtraConfigBuilder] = extraConfig), table;
}
function sqliteTableWithCasing(casing) {
  return (name, columns, extraConfig) => sqliteTableBase(name, columns, extraConfig, void 0, casing);
}
var sqliteTable = sqliteTableWithCasing(void 0);

// quick-start/node_modules/drizzle-orm/sqlite-core/dialect.js
var escapeSQLiteName = memoizeEscape((name) => `"${name.replace(/"/g, '""')}"`), rqbChunks = {
  json: new StringChunk("json"),
  object: new StringChunk("_object("),
  groupArray: new StringChunk("_group_array(json_object("),
  groupArrayClose: new StringChunk("))"),
  relationFrom: new StringChunk(' as "r" from ('),
  relationClose: new StringChunk(') as "t") as ')
}, SQLiteDialect = class {
  static [entityKind] = "SQLiteDialect";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  codecs;
  mapperGenerators;
  constructor(config) {
    this.codecs = new CodecsCollection(resolveSQLiteTypeAlias, config?.codecs), this.mapperGenerators = config?.useJitMappers ? {
      rows: makeJitQueryMapper,
      relationalRows: makeJitRqbMapper
    } : {
      rows: makeDefaultQueryMapper,
      relationalRows: makeDefaultRqbMapper
    };
  }
  escapeName(name) {
    return escapeSQLiteName(name);
  }
  escapeParam(_num) {
    return "?";
  }
  escapeString(str) {
    return `'${str.replace(/'/g, "''")}'`;
  }
  buildWithCTE(queries) {
    if (!queries?.length) return;
    let queriesLen = queries.length, withSqlChunks = new Array(queriesLen + 1), writeIdx = 0;
    withSqlChunks[writeIdx++] = commonStringChunks["with "];
    for (let i = 0; i < queriesLen; ++i) {
      let w = queries[i];
      withSqlChunks[writeIdx++] = i < queriesLen - 1 ? sql`${sql.identifier(w._.alias)} as (${w._.sql}), ` : sql`${sql.identifier(w._.alias)} as (${w._.sql}) `;
    }
    return new SQL(withSqlChunks);
  }
  buildDeleteQuery({ table, where, returning, withList, limit, orderBy }) {
    let withSql = this.buildWithCTE(withList), returningSql = returning ? sql` returning ${this.buildSelection(returning, {
      isSingleTable: !0,
      table
    })}` : void 0, whereSql = where ? sql` where ${where}` : void 0, orderBySql = this.buildOrderBy(orderBy), limitSql = this.buildLimit(limit);
    return sql`${withSql}delete from ${table}${whereSql}${returningSql}${orderBySql}${limitSql}`;
  }
  buildUpdateSet(table, set) {
    let tableColumns = table[Table.Symbol.Columns], columnNames = Object.keys(tableColumns).filter((colName) => set[colName] !== void 0 || tableColumns[colName]?.onUpdateFn !== void 0), setLength = columnNames.length, setArr = new Array(setLength);
    for (let i = 0; i < columnNames.length; ++i) {
      let colName = columnNames[i], col = tableColumns[colName], value;
      if (set[colName] !== void 0) value = set[colName];
      else {
        let updateRes = col.onUpdateFn?.();
        value = is(updateRes, SQL) ? updateRes : sql.param(updateRes, col);
      }
      setArr[i] = i < setLength - 1 ? sql`${sql.identifier(col.name)} = ${value}, ` : sql`${sql.identifier(col.name)} = ${value}`;
    }
    return new SQL(setArr);
  }
  buildUpdateQuery({ table, set, where, returning, withList, joins, from, limit, orderBy }) {
    let withSql = this.buildWithCTE(withList), setSql = this.buildUpdateSet(table, set), fromSql = from && new SQL([commonStringChunks[" from "], this.buildFromTable(from)]), joinsSql = this.buildJoins(joins), returningSql = returning ? sql` returning ${this.buildSelection(returning, {
      isSingleTable: !0,
      table
    })}` : void 0, whereSql = where ? sql` where ${where}` : void 0, orderBySql = this.buildOrderBy(orderBy), limitSql = this.buildLimit(limit);
    return sql`${withSql}update ${table} set ${setSql}${fromSql}${joinsSql}${whereSql}${returningSql}${orderBySql}${limitSql}`;
  }
  /**
  * Builds selection SQL with provided fields/expressions
  *
  * Examples:
  *
  * `select <selection> from`
  *
  * `insert ... returning <selection>`
  *
  * If `isSingleTable` is true, then columns won't be prefixed with table name
  */
  buildSelection(fields, { isSingleTable = !1, table } = {}) {
    let { length: columnsLen } = fields, chunks = [], tableKind = chunkKindOf(table), tableName = table ? isChunk(table, tableKind, chunkKinds.sql) || isChunk(table, tableKind, chunkKinds.subquery) ? void 0 : table[Table.Symbol.IsAlias] || table[Table.Symbol.Schema] === void 0 ? table[Table.Symbol.Name] : `${table[Table.Symbol.Schema]}.${table[Table.Symbol.Name]}` : void 0;
    for (let i = 0; i < columnsLen; ++i) {
      let { field, fieldType } = fields[i];
      switch (fieldType) {
        case "Column": {
          let name;
          isSingleTable ? name = field.isAlias ? sql.identifier(getOriginalColumnFromAlias(field).name) : sql.identifier(field.name) : name = field.isAlias ? getOriginalColumnFromAlias(field) : field, chunks.push(field.isAlias ? sql`${name} as ${field}` : name);
          break;
        }
        case "SQL.Aliased":
          if (field.isSelectionField) {
            let query = !isSingleTable && field.origin !== void 0 ? sql`${sql.identifier(field.origin)}.${sql.identifier(field.fieldAlias)}` : sql.identifier(field.fieldAlias);
            chunks.push(query);
          } else {
            if (isSingleTable && tableName !== void 0) {
              let { queryChunks } = field.sql, newChunks = new Array(queryChunks.length), abort = !1;
              for (let i2 = 0; i2 < queryChunks.length; ++i2) {
                let c = queryChunks[i2];
                if (is(c, Column)) {
                  let { table: table2 } = c;
                  if ((table2[Table.Symbol.IsAlias] || table2[Table.Symbol.Schema] === void 0 ? table2[Table.Symbol.Name] : `${table2[Table.Symbol.Schema]}.${table2[Table.Symbol.Name]}`) !== tableName) {
                    abort = !0;
                    break;
                  }
                  newChunks[i2] = sql.identifier(c.name);
                } else newChunks[i2] = c;
              }
              if (abort) chunks.push(field.sql);
              else {
                let newSql = new SQL(newChunks);
                field.sql.shouldInlineParams && newSql.inlineParams(), chunks.push(newSql);
              }
            } else chunks.push(field.sql);
            chunks.push(sql` as ${sql.identifier(field.fieldAlias)}`);
          }
          break;
        case "SQL":
          if (isSingleTable && tableName !== void 0) {
            let { queryChunks } = field, newChunks = new Array(queryChunks.length), abort = !1;
            for (let i2 = 0; i2 < queryChunks.length; ++i2) {
              let c = queryChunks[i2];
              if (is(c, Column)) {
                let { table: table2 } = c;
                if ((table2[Table.Symbol.IsAlias] || table2[Table.Symbol.Schema] === void 0 ? table2[Table.Symbol.Name] : `${table2[Table.Symbol.Schema]}.${table2[Table.Symbol.Name]}`) !== tableName) {
                  abort = !0;
                  break;
                }
                newChunks[i2] = sql.identifier(c.name);
              } else newChunks[i2] = c;
            }
            if (abort) chunks.push(field);
            else {
              let newSql = new SQL(newChunks);
              field.shouldInlineParams && newSql.inlineParams(), chunks.push(newSql);
            }
          } else chunks.push(field);
          break;
        case "Subquery":
          if (field._.isWith)
            chunks.push(field);
          else {
            let inner = sql`(${field._.sql})`;
            chunks.push(sql`${inner} ${sql.identifier(field._.alias)}`);
          }
      }
      i < columnsLen - 1 && chunks.push(commonStringChunks[", "]);
    }
    return new SQL(chunks);
  }
  buildJoins(joins) {
    if (!joins || joins.length === 0) return;
    let joinsArray = [];
    if (joins) for (let [index, joinMeta] of joins.entries()) {
      index === 0 && joinsArray.push(commonStringChunks[" "]);
      let table = joinMeta.table, onSql = joinMeta.on ? sql` on ${joinMeta.on}` : void 0;
      is(table, SQLiteTable) ? joinsArray.push(sql`${new StringChunk(joinMeta.joinType)} join ${table[Table.Symbol.IsAlias] ? aliasedTableSQL(table) : table}${onSql}`) : joinsArray.push(sql`${new StringChunk(joinMeta.joinType)} join ${table}${onSql}`), index < joins.length - 1 && joinsArray.push(commonStringChunks[" "]);
    }
    return new SQL(joinsArray);
  }
  buildLimit(limit) {
    return limit === void 0 ? void 0 : sql` limit ${limit}`;
  }
  buildOrderBy(orderBy) {
    let orderByList = [];
    if (orderBy) for (let [index, orderByValue] of orderBy.entries())
      orderByList.push(orderByValue), index < orderBy.length - 1 && orderByList.push(commonStringChunks[", "]);
    return orderByList.length > 0 ? sql` order by ${sql.join(orderByList)}` : void 0;
  }
  buildFromTable(table) {
    if (is(table, Table) && table[Table.Symbol.IsAlias]) return aliasedTableSQL(table);
    if (is(table, View) && table[ViewBaseConfig].isAlias) {
      let fullName = sql`${sql.identifier(table[ViewBaseConfig].originalName)}`;
      return table[ViewBaseConfig].schema && (fullName = sql`${sql.identifier(table[ViewBaseConfig].schema)}.${fullName}`), sql`${fullName} ${sql.identifier(table[ViewBaseConfig].name)}`;
    }
    return table;
  }
  buildSelectQuery({ withList, fields, fieldsFlat, where, having, table, joins, orderBy, groupBy, limit, offset, distinct, setOperators }) {
    let fieldsList = fieldsFlat ?? orderSelectedFields(fields, void 0, this.codecs), tableKind = chunkKindOf(table), ownTableName = isChunk(table, tableKind, chunkKinds.subquery) ? table._.alias : isChunk(table, tableKind, chunkKinds.view) ? table[ViewBaseConfig].name : isChunk(table, tableKind, chunkKinds.sql) ? void 0 : getTableName(table);
    for (let f of fieldsList) if (is(f.field, Column) && getTableName(f.field.table) !== ownTableName && !((table2) => joins?.some(({ alias }) => alias === (table2[Table.Symbol.IsAlias] ? getTableName(table2) : table2[Table.Symbol.BaseName])))(f.field.table)) {
      let tableName = getTableName(f.field.table);
      throw new Error(`Your "${f.path.join("->")}" field references a column "${tableName}"."${f.field.name}", but the table "${tableName}" is not part of the query! Did you forget to join it?`);
    }
    let isSingleTable = !joins || joins.length === 0, withSql = this.buildWithCTE(withList), distinctSql = distinct ? sql` distinct` : void 0, selection = this.buildSelection(fieldsList, {
      isSingleTable,
      table
    }), tableSql = this.buildFromTable(table), joinsSql = this.buildJoins(joins), whereSql = where ? sql` where ${where}` : void 0, havingSql = having ? sql` having ${having}` : void 0, groupByList = [];
    if (groupBy) for (let [index, groupByValue] of groupBy.entries())
      groupByList.push(groupByValue), index < groupBy.length - 1 && groupByList.push(commonStringChunks[", "]);
    let groupBySql = groupByList.length > 0 ? sql` group by ${sql.join(groupByList)}` : void 0, orderBySql = this.buildOrderBy(orderBy), limitSql = this.buildLimit(limit), offsetSql = offset === void 0 ? void 0 : sql` offset ${offset}`, finalQuery = sql`${withSql}select${distinctSql} ${selection} from ${tableSql}${joinsSql}${whereSql}${groupBySql}${havingSql}${orderBySql}${limitSql}${offsetSql}`;
    return setOperators.length > 0 ? this.buildSetOperations(finalQuery, fieldsList, setOperators) : finalQuery;
  }
  buildSetOperations(leftSelect, outputSelection, setOperators) {
    let operandTypes = [];
    for (let i = 0; i < setOperators.length; ++i) {
      let setOperator = setOperators[i];
      leftSelect = this.buildSetOperationQuery({
        leftSelect,
        setOperator
      });
      let rightSelection = orderSelectedFields(setOperator.rightSelect.getSelectedFields());
      for (let j = 0; j < outputSelection.length; ++j) {
        let l = outputSelection[j], lPath = l.path.join("."), r = rightSelection.find((e) => e.path.join(".") === lPath), lc = l.codecOverride ?? l.column?.codec, rc = r.codecOverride ?? r.column?.codec;
        i === 0 && lc && (operandTypes[j] = /* @__PURE__ */ new Set()).add(l.column?.codec ?? lc), rc && (operandTypes[j] ??= /* @__PURE__ */ new Set()).add(r.column?.codec ?? rc), l.codecOverride = lc && rc ? resolveUnionType(lc, rc) : lc;
      }
    }
    for (let i = 0; i < outputSelection.length; ++i) {
      let out = outputSelection[i];
      if (!out.codecOverride) continue;
      let types = operandTypes[i];
      if (types?.has("blob:bigint") && types.has("numeric:bigint")) {
        let fromBlob = this.codecs.get(out.column, "normalize", "blob:bigint"), fromNumeric = this.codecs.get(out.column, "normalize", "numeric:bigint");
        if (fromBlob && fromNumeric) {
          out.codec = (value) => typeof value == "object" ? fromBlob(value) : fromNumeric(value);
          continue;
        }
      }
      out.codec = this.codecs.get(out.column, "normalize", out.codecOverride);
    }
    return leftSelect;
  }
  buildSetOperationQuery({ leftSelect, setOperator: { type, isAll, rightSelect, limit, orderBy, offset } }) {
    let leftChunk = sql`${leftSelect.getSQL()} `, rightChunk = sql`${rightSelect.getSQL()}`, orderBySql;
    if (orderBy && orderBy.length > 0) {
      let orderByValues = [];
      for (let singleOrderBy of orderBy) is(singleOrderBy, SQLiteColumn) ? orderByValues.push(sql.identifier(singleOrderBy.name)) : is(singleOrderBy, SQL) ? orderByValues.push(sql`${unqualifyColumns(singleOrderBy)}`) : orderByValues.push(sql`${singleOrderBy}`);
      orderBySql = sql` order by ${sql.join(orderByValues, commonStringChunks[", "])}`;
    }
    let limitSql = limit === void 0 ? void 0 : sql` limit ${limit}`, operatorChunk = new StringChunk(`${type} ${isAll ? "all " : ""}`), offsetSql = offset === void 0 ? void 0 : sql` offset ${offset}`;
    return sql`${leftChunk}${operatorChunk}${rightChunk}${orderBySql}${limitSql}${offsetSql}`;
  }
  buildInsertQuery({ table, values: valuesOrSelect, onConflict, returning, withList, select, columnList }) {
    let columns = table[Table.Symbol.Columns], colEntries = columnList ? columnList.map((name) => [name, columns[name]]) : Object.entries(columns), colEntriesFiltered = select && !is(valuesOrSelect, SQL) ? Object.keys(valuesOrSelect.getSelectedFields()).map((key) => [key, columns[key]]) : colEntries.filter(([_, col]) => !col.shouldDisableInsert()), insertOrderArr = new Array(colEntriesFiltered.length * 2 + 1), writeIdx = 0;
    insertOrderArr[writeIdx++] = commonStringChunks["("];
    for (let i = 0; i < colEntriesFiltered.length; ++i) {
      let [, { name }] = colEntriesFiltered[i];
      insertOrderArr[writeIdx++] = sql.identifier(name), i < colEntriesFiltered.length - 1 && (insertOrderArr[writeIdx++] = commonStringChunks[", "]);
    }
    insertOrderArr[writeIdx++] = commonStringChunks[")"];
    let insertOrder = new SQL(insertOrderArr), valuesSqlList;
    if (select) valuesSqlList = [valuesOrSelect.getSQL()];
    else {
      let values = valuesOrSelect, cells = new Array(values.length * colEntriesFiltered.length), writeIdx2 = 0;
      for (let valueIndex = 0; valueIndex < values.length; ++valueIndex) {
        let value = values[valueIndex];
        for (let i = 0; i < colEntriesFiltered.length; ++i) {
          let [fieldName, col] = colEntriesFiltered[i], colValue = value[fieldName];
          colValue === void 0 ? col.defaultFn !== void 0 ? cells[writeIdx2++] = col.defaultFn() : col.default !== null && col.default !== void 0 ? cells[writeIdx2++] = col.default : col.onUpdateFn !== void 0 ? cells[writeIdx2++] = col.onUpdateFn() : cells[writeIdx2++] = commonStringChunks.null : cells[writeIdx2++] = colValue;
        }
      }
      valuesSqlList = [commonStringChunks["values "], new ValueRows(cells, colEntriesFiltered.map(([, col]) => col))];
    }
    let withSql = this.buildWithCTE(withList), valuesSql = new SQL(valuesSqlList), returningSql = returning ? sql` returning ${this.buildSelection(returning, {
      isSingleTable: !0,
      table
    })}` : void 0, onConflictSql = onConflict?.length ? sql.join(onConflict) : void 0;
    return sql`${withSql}insert into ${table} ${insertOrder} ${valuesSql}${onConflictSql}${returningSql}`;
  }
  sqlToQuery(sql2, invokeSource) {
    return sql2.toQuery({
      escapeName: this.escapeName,
      escapeParam: this.escapeParam,
      escapeString: this.escapeString,
      codecs: this.codecs,
      invokeSource
    });
  }
  buildRelationalQuery(config) {
    let chunks = [], selection = this.collectRelationalQuery(config, chunks);
    return {
      sql: new SQL(chunks),
      selection
    };
  }
  collectRelationalQuery({ schema, table, tableConfig, queryConfig: config, relationWhere, mode, nested, errorPath, depth, through, jsonb, withSubqueries }, collectTo) {
    let selection = [], isSingle = mode === "first", params = config === !0 ? void 0 : config, currentPath = errorPath ?? "", currentDepth = depth ?? 0, collector = withSubqueries ?? { subqueries: /* @__PURE__ */ new Map() };
    currentDepth || (collectSubquery(collector, table), table = aliasedTable(table, `d${currentDepth}`));
    let tableRef = table[Qualifier], limit = isSingle ? 1 : params?.limit, offset = params?.offset, { sql: where } = relationalQueryWhereToSQL(table, params, tableConfig.relations, schema, collector, relationWhere), order = params?.orderBy ? relationsOrderToSQL(table, params.orderBy, tableConfig.relations, schema, collector) : void 0, withParam = params ? params.with : void 0, withKeys = [];
    if (withParam)
      for (let key of Object.keys(withParam)) withParam[key] && withKeys.push(key);
    let withIdx = currentDepth ? -1 : collectTo.length;
    currentDepth || collectTo.push(void 0), collectTo.push(commonStringChunks["select "]);
    let selected = buildRqbColumns(tableRef, tableConfig.table[TableColumns], selection, !!nested, tableConfig.name, this.codecs, collectTo, params?.columns) ? 1 : 0;
    if (params?.extras) {
      let mark = collectTo.length;
      selected && collectTo.push(commonStringChunks[", "]);
      let extras = relationExtrasToSQL(table, params.extras, this.codecs, !!nested, collectTo);
      selection.push(...extras.selection), extras.sql ? ++selected : collectTo.length = mark;
    }
    if (!selected && !withKeys.length) throw new DrizzleError({ message: `No fields selected for table "${tableConfig.name}"${currentPath ? ` ("${currentPath}")` : ""}` });
    for (let k of withKeys) {
      let join = withParam[k], relation = tableConfig.relations[k];
      if (!relation) throw new DrizzleError({ message: `Unknown relation "${tableConfig.name}" -> "${k}"` });
      let isSingle2 = relation.relationType === "one";
      collectSubquery(collector, relation.targetTable), collectSubquery(collector, relation.throughTable);
      let targetTable = aliasedTable(relation.targetTable, `d${currentDepth + 1}`), throughTable = relation.throughTable ? aliasedTable(relation.throughTable, `tr${currentDepth}`) : void 0, { filter, joinCondition } = relationToSQL(relation, table, targetTable, throughTable);
      selected++ && collectTo.push(commonStringChunks[", "]);
      let jsonIdx = collectTo.length;
      collectTo.push(void 0, rqbChunks.relationFrom);
      let innerSelection = this.collectRelationalQuery({
        table: targetTable,
        mode: isSingle2 ? "first" : "many",
        schema,
        queryConfig: join,
        tableConfig: schema[relation.targetTableName],
        relationWhere: filter,
        nested: !0,
        errorPath: `${currentPath.length ? `${currentPath}.` : ""}${k}`,
        depth: currentDepth + 1,
        withSubqueries: collector,
        through: throughTable ? {
          table: throughTable,
          condition: joinCondition
        } : void 0,
        jsonb
      }, collectTo);
      collectTo.push(rqbChunks.relationClose, sql.identifier(k));
      let jsonChunks = [
        commonStringChunks["(select "],
        nested ? jsonb : rqbChunks.json,
        isSingle2 ? rqbChunks.object : rqbChunks.groupArray
      ];
      for (let i = 0; i < innerSelection.length; ++i) {
        let s = innerSelection[i];
        i && jsonChunks.push(commonStringChunks[", "]), jsonChunks.push(new StringChunk(this.escapeString(s.key)), commonStringChunks[", "]), s.selection ? jsonChunks.push(jsonb, commonStringChunks["("], sql.identifier(s.key), commonStringChunks[")"]) : jsonChunks.push(sql.identifier(s.key));
      }
      jsonChunks.push(isSingle2 ? commonStringChunks[")"] : rqbChunks.groupArrayClose), collectTo[jsonIdx] = new SQL(jsonChunks), selection.push({
        field: targetTable,
        fieldType: "Nested",
        key: k,
        selection: innerSelection,
        isArray: !isSingle2,
        isOptional: (relation.optional ?? !1) || join !== !0 && !!join.where
      });
    }
    return collectTo.push(commonStringChunks[" from "]), getTableAsAliasSQL(table, collectTo), through && (collectTo.push(commonStringChunks[" inner join "]), getTableAsAliasSQL(through.table, collectTo), collectTo.push(commonStringChunks[" on "], ...through.condition)), where && collectTo.push(commonStringChunks[" where "], ...where), order && collectTo.push(commonStringChunks[" order by "], ...order), limit !== void 0 && collectTo.push(commonStringChunks[" limit "], limit), offset !== void 0 && collectTo.push(commonStringChunks[" offset "], offset), withIdx !== -1 && (collectTo[withIdx] = this.buildWithCTE([...collector.subqueries.values()])), selection;
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/query-builders/query-builder.js
var QueryBuilder = class {
  static [entityKind] = "SQLiteQueryBuilder";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  dialect;
  dialectConfig;
  constructor(dialect) {
    this.dialect = is(dialect, SQLiteDialect) ? dialect : void 0, this.dialectConfig = is(dialect, SQLiteDialect) ? void 0 : dialect;
  }
  $with = (alias, selection) => {
    let queryBuilder = this;
    return { as: (qb) => {
      typeof qb == "function" && (qb = qb(queryBuilder));
      let sql2 = qb.getSQL();
      return new Proxy(new WithSubquery(sql2, selection ?? ("getSelectedFields" in qb ? qb.getSelectedFields() ?? {} : {}), alias, !0), new SelectionProxyHandler({
        alias,
        sqlAliasedBehavior: "alias",
        sqlBehavior: "error"
      }));
    } };
  };
  with(...queries) {
    let self = this;
    function select(fields) {
      return new SQLiteSelectBuilder({
        fields: fields ?? void 0,
        session: void 0,
        dialect: self.getDialect(),
        withList: queries
      });
    }
    function selectDistinct(fields) {
      return new SQLiteSelectBuilder({
        fields: fields ?? void 0,
        session: void 0,
        dialect: self.getDialect(),
        withList: queries,
        distinct: !0
      });
    }
    return {
      select,
      selectDistinct
    };
  }
  select(fields) {
    return new SQLiteSelectBuilder({
      fields: fields ?? void 0,
      session: void 0,
      dialect: this.getDialect()
    });
  }
  selectDistinct(fields) {
    return new SQLiteSelectBuilder({
      fields: fields ?? void 0,
      session: void 0,
      dialect: this.getDialect(),
      distinct: !0
    });
  }
  getDialect() {
    return this.dialect || (this.dialect = new SQLiteDialect(this.dialectConfig)), this.dialect;
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/query-builders/insert.js
var SQLiteInsertBuilder = class {
  table;
  session;
  dialect;
  withList;
  columnList;
  builder;
  static [entityKind] = "SQLiteInsertBuilder";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(table, session, dialect, withList, columnList, builder = SQLiteInsertBase) {
    this.table = table, this.session = session, this.dialect = dialect, this.withList = withList, this.columnList = columnList, this.builder = builder;
  }
  values(values) {
    if (values = Array.isArray(values) ? values : [values], values.length === 0) throw new Error("values() must be called with at least one value");
    return new this.builder(this.table, values, this.session, this.dialect, this.withList, !1, this.columnList);
  }
  select(selectQuery) {
    let select = typeof selectQuery == "function" ? selectQuery(new QueryBuilder()) : selectQuery;
    if (!is(select, SQL)) {
      let insertCols = Object.keys(this.table[Table.Symbol.Columns]), selected = Object.keys(select._.selectedFields);
      for (let col of selected) if (!insertCols.includes(col)) throw new Error(`Insert select error: column "${col}" does not exist in table "${this.table[Table.Symbol.Name]}"`);
    }
    return new this.builder(this.table, select, this.session, this.dialect, this.withList, !0, this.columnList);
  }
}, SQLiteInsertBase = class {
  session;
  dialect;
  static [entityKind] = "SQLiteInsert";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  config;
  constructor(table, values, session, dialect, withList, select, columnList) {
    this.session = session, this.dialect = dialect, this.config = {
      table,
      values,
      withList,
      select,
      columnList
    };
  }
  returning(fields = this.config.table[SQLiteTable.Symbol.Columns]) {
    return this.config.returning = orderSelectedFields(fields, void 0, this.dialect.codecs), this;
  }
  /**
  * Adds an `on conflict do nothing` clause to the query.
  *
  * Calling this method simply avoids inserting a row as it's alternative action.
  *
  * See docs: {@link https://orm.drizzle.team/docs/insert#on-conflict-do-nothing}
  *
  * @param config The `target` and `where` clauses.
  *
  * @example
  * ```ts
  * // Insert one row and cancel the insert if there's a conflict
  * await db.insert(cars)
  *   .values({ id: 1, brand: 'BMW' })
  *   .onConflictDoNothing();
  *
  * // Explicitly specify conflict target
  * await db.insert(cars)
  *   .values({ id: 1, brand: 'BMW' })
  *   .onConflictDoNothing({ target: cars.id });
  * ```
  */
  onConflictDoNothing(config = {}) {
    if (this.config.onConflict || (this.config.onConflict = []), config.target === void 0) this.config.onConflict.push(sql` on conflict do nothing`);
    else {
      let targetSql = Array.isArray(config.target) ? sql`${config.target}` : sql`${[config.target]}`, whereSql = config.where ? sql` where ${config.where}` : sql``;
      this.config.onConflict.push(sql` on conflict ${targetSql}${whereSql} do nothing`);
    }
    return this;
  }
  onConflictDoUpdate(config) {
    if (config.where && (config.targetWhere || config.setWhere)) throw new Error('You cannot use both "where" and "targetWhere"/"setWhere" at the same time - "where" is deprecated, use "targetWhere" or "setWhere" instead.');
    this.config.onConflict || (this.config.onConflict = []);
    let whereSql = config.where ? sql` where ${config.where}` : void 0, targetWhereSql = config.targetWhere ? sql` where ${config.targetWhere}` : void 0, setWhereSql = config.setWhere ? sql` where ${config.setWhere}` : void 0, targetSql = Array.isArray(config.target) ? sql`${config.target}` : sql`${[config.target]}`, setSql = this.dialect.buildUpdateSet(this.config.table, mapUpdateSet(this.config.table, config.set));
    return this.config.onConflict.push(sql` on conflict ${targetSql}${targetWhereSql} do update set ${setSql}${whereSql}${setWhereSql}`), this;
  }
  getSQL() {
    return this.dialect.buildInsertQuery(this.config);
  }
  toSQL() {
    return this.dialect.sqlToQuery(this.getSQL());
  }
  $dynamic() {
    return this;
  }
  /**
  * Prepares the query on the session, for every runtime. The runtime's builder narrows the return type.
  *
  * @internal
  */
  _prepare(prepare = !1) {
    return this.session.prepareQuery(this.dialect.sqlToQuery(this.getSQL()), "arrays", prepare, this.config.returning ? "all" : "run", this.config.returning ? this.dialect.mapperGenerators.rows(this.config.returning, void 0) : void 0);
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/query-builders/query.js
var RelationalQueryBuilder = class {
  mode;
  schema;
  table;
  tableConfig;
  dialect;
  session;
  forbidJsonb;
  builder;
  static [entityKind] = "SQLiteRelationalQueryBuilderV2";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(mode, schema, table, tableConfig, dialect, session, forbidJsonb, builder = SQLiteRelationalQuery) {
    this.mode = mode, this.schema = schema, this.table = table, this.tableConfig = tableConfig, this.dialect = dialect, this.session = session, this.forbidJsonb = forbidJsonb, this.builder = builder;
  }
  findMany(config) {
    return new this.builder(this.mode, this.schema, this.table, this.tableConfig, this.dialect, this.session, config ?? !0, "many", this.forbidJsonb);
  }
  findFirst(config) {
    return new this.builder(this.mode, this.schema, this.table, this.tableConfig, this.dialect, this.session, config ?? !0, "first", this.forbidJsonb);
  }
}, SQLiteRelationalQuery = class {
  schema;
  tableConfig;
  dialect;
  session;
  config;
  forbidJsonb;
  static [entityKind] = "SQLiteRelationalQueryV2";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  mapper;
  /** @internal */
  mode;
  /** @internal */
  table;
  /** @internal */
  resultKind;
  constructor(resultKind, schema, table, tableConfig, dialect, session, config, mode, forbidJsonb) {
    this.schema = schema, this.tableConfig = tableConfig, this.dialect = dialect, this.session = session, this.config = config, this.forbidJsonb = forbidJsonb, this.resultKind = resultKind, this.mode = mode, this.table = table;
  }
  getSQL() {
    return this._getQuery().sql;
  }
  /** @internal */
  _getQuery() {
    let jsonb = this.forbidJsonb ? sql`json` : sql`jsonb`;
    return this.dialect.buildRelationalQuery({
      schema: this.schema,
      table: this.table,
      tableConfig: this.tableConfig,
      queryConfig: this.config,
      mode: this.mode,
      jsonb
    });
  }
  _toSQL() {
    let query = this._getQuery();
    return {
      query,
      builtQuery: this.dialect.sqlToQuery(query.sql)
    };
  }
  toSQL() {
    return this._toSQL().builtQuery;
  }
  /**
  * Prepares the query on the session, for every runtime. The runtime's builder narrows the return type.
  *
  * @internal
  */
  _prepare(prepare = !1) {
    let { query, builtQuery } = this._toSQL(), mapper = this.mapper ??= this.dialect.mapperGenerators.relationalRows({
      isFirst: this.mode === "first",
      parseJson: !0,
      parseJsonIfString: !1,
      rootJsonMappers: !1,
      selection: query.selection,
      arrayModeRoot: !0
    });
    return this.session.prepareQuery(builtQuery, "arrays", prepare, "all", mapper);
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/query-builders/update.js
var SQLiteUpdateBuilder = class {
  table;
  session;
  dialect;
  withList;
  builder;
  static [entityKind] = "SQLiteUpdateBuilder";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(table, session, dialect, withList, builder = SQLiteUpdateBase) {
    this.table = table, this.session = session, this.dialect = dialect, this.withList = withList, this.builder = builder;
  }
  set(values) {
    return new this.builder(this.table, mapUpdateSet(this.table, values), this.session, this.dialect, this.withList);
  }
}, SQLiteUpdateBase = class {
  session;
  dialect;
  static [entityKind] = "SQLiteUpdate";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  config;
  constructor(table, set, session, dialect, withList) {
    this.session = session, this.dialect = dialect, this.config = {
      set,
      table,
      withList,
      joins: []
    };
  }
  from(source) {
    return this.config.from = source, this;
  }
  createJoin(joinType) {
    return ((table, on) => {
      let tableName = getTableLikeName(table);
      if (typeof tableName == "string" && this.config.joins.some((join) => join.alias === tableName)) throw new Error(`Alias "${tableName}" is already used in this query`);
      if (typeof on == "function") {
        let from = this.config.from ? is(table, SQLiteTable) ? table[Table.Symbol.Columns] : is(table, Subquery) ? table._.selectedFields : is(table, SQLiteViewBase) ? table[ViewBaseConfig].selectedFields : void 0 : void 0;
        on = on(new Proxy(this.config.table[Table.Symbol.Columns], new SelectionProxyHandler({
          sqlAliasedBehavior: "sql",
          sqlBehavior: "sql"
        })), from && new Proxy(from, new SelectionProxyHandler({
          sqlAliasedBehavior: "sql",
          sqlBehavior: "sql"
        })));
      }
      return this.config.joins.push({
        on,
        table,
        joinType,
        alias: tableName
      }), this;
    });
  }
  leftJoin = this.createJoin("left");
  rightJoin = this.createJoin("right");
  innerJoin = this.createJoin("inner");
  fullJoin = this.createJoin("full");
  /**
  * Adds a 'where' clause to the query.
  *
  * Calling this method will update only those rows that fulfill a specified condition.
  *
  * See docs: {@link https://orm.drizzle.team/docs/update}
  *
  * @param where the 'where' clause.
  *
  * @example
  * You can use conditional operators and `sql function` to filter the rows to be updated.
  *
  * ```ts
  * // Update all cars with green color
  * db.update(cars).set({ color: 'red' })
  *   .where(eq(cars.color, 'green'));
  * // or
  * db.update(cars).set({ color: 'red' })
  *   .where(sql`${cars.color} = 'green'`)
  * ```
  *
  * You can logically combine conditional operators with `and()` and `or()` operators:
  *
  * ```ts
  * // Update all BMW cars with a green color
  * db.update(cars).set({ color: 'red' })
  *   .where(and(eq(cars.color, 'green'), eq(cars.brand, 'BMW')));
  *
  * // Update all cars with the green or blue color
  * db.update(cars).set({ color: 'red' })
  *   .where(or(eq(cars.color, 'green'), eq(cars.color, 'blue')));
  * ```
  */
  where(where) {
    return this.config.where = where, this;
  }
  orderBy(...columns) {
    if (typeof columns[0] == "function") {
      let orderBy = columns[0](new Proxy(this.config.table[Table.Symbol.Columns], new SelectionProxyHandler({
        sqlAliasedBehavior: "alias",
        sqlBehavior: "sql"
      }))), orderByArray = Array.isArray(orderBy) ? orderBy : [orderBy];
      this.config.orderBy = orderByArray;
    } else {
      let orderByArray = columns;
      this.config.orderBy = orderByArray;
    }
    return this;
  }
  limit(limit) {
    return this.config.limit = limit, this;
  }
  returning(fields = this.config.table[SQLiteTable.Symbol.Columns]) {
    return this.config.returning = orderSelectedFields(fields, void 0, this.dialect.codecs), this;
  }
  getSQL() {
    return this.dialect.buildUpdateQuery(this.config);
  }
  toSQL() {
    return this.dialect.sqlToQuery(this.getSQL());
  }
  $dynamic() {
    return this;
  }
  /**
  * Prepares the query on the session, for every runtime. The runtime's builder narrows the return type.
  *
  * @internal
  */
  _prepare(prepare = !1) {
    return this.session.prepareQuery(this.dialect.sqlToQuery(this.getSQL()), "arrays", prepare, this.config.returning ? "all" : "run", this.config.returning ? this.dialect.mapperGenerators.rows(this.config.returning, void 0) : void 0);
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/db.js
var SQLiteDatabase = class {
  builders;
  dialect;
  session;
  forbidJsonb;
  static [entityKind] = "SQLiteBaseDatabase";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  query;
  constructor(builders, resultKind, dialect, session, relations, forbidJsonb) {
    this.builders = builders, this.dialect = dialect, this.session = session, this.forbidJsonb = forbidJsonb, this._ = {
      relations,
      session
    };
    let query = {};
    for (let [tableName, relation] of Object.entries(relations)) query[tableName] = new RelationalQueryBuilder(resultKind, relations, relations[relation.name].table, relation, dialect, session, forbidJsonb, builders.relationalQuery);
    this.query = query;
  }
  /**
  * Creates a subquery that defines a temporary named result set as a CTE.
  *
  * It is useful for breaking down complex queries into simpler parts and for reusing the result set in subsequent parts of the query.
  *
  * See docs: {@link https://orm.drizzle.team/docs/select#with-clause}
  *
  * @param alias The alias for the subquery.
  *
  * Failure to provide an alias will result in a DrizzleTypeError, preventing the subquery from being referenced in other queries.
  *
  * @example
  *
  * ```ts
  * // Create a subquery with alias 'sq' and use it in the select query
  * const sq = db.$with('sq').as(db.select().from(users).where(eq(users.id, 42)));
  *
  * const result = await db.with(sq).select().from(sq);
  * ```
  *
  * To select arbitrary SQL values as fields in a CTE and reference them in other CTEs or in the main query, you need to add aliases to them:
  *
  * ```ts
  * // Select an arbitrary SQL value as a field in a CTE and reference it in the main query
  * const sq = db.$with('sq').as(db.select({
  *   name: sql<string>`upper(${users.name})`.as('name'),
  * })
  * .from(users));
  *
  * const result = await db.with(sq).select({ name: sq.name }).from(sq);
  * ```
  */
  $with = (alias, selection) => ({ as: (qb) => {
    typeof qb == "function" && (qb = qb(new QueryBuilder(this.dialect)));
    let sql2 = qb.getSQL();
    return new Proxy(new WithSubquery(sql2, selection ?? ("getSelectedFields" in qb ? qb.getSelectedFields() ?? {} : {}), alias, !0), new SelectionProxyHandler({
      alias,
      sqlAliasedBehavior: "alias",
      sqlBehavior: "error"
    }));
  } });
  $count(source, filters) {
    return new this.builders.count({
      source,
      filters,
      session: this.session,
      dialect: this.dialect
    });
  }
  with(...queries) {
    return {
      select: (fields) => this.buildSelect(fields, void 0, queries),
      selectDistinct: (fields) => this.buildSelect(fields, !0, queries),
      update: (table) => this.buildUpdate(table, queries),
      insert: (table, ...columns) => this.buildInsert(table, columns, queries),
      delete: (table) => this.buildDelete(table, queries)
    };
  }
  select(fields) {
    return this.buildSelect(fields, void 0, void 0);
  }
  selectDistinct(fields) {
    return this.buildSelect(fields, !0, void 0);
  }
  update(table) {
    return this.buildUpdate(table, void 0);
  }
  insert(into, ...columns) {
    return this.buildInsert(into, columns, void 0);
  }
  delete(from) {
    return this.buildDelete(from, void 0);
  }
  run(query) {
    return this.rawQuery(query, "raw", "run");
  }
  all(query, mode) {
    return this.rawQuery(query, mode ?? "objects", "all");
  }
  get(query, mode) {
    return this.rawQuery(query, mode ?? "objects", "get");
  }
  values(query) {
    return this.rawQuery(query, "arrays", "values");
  }
  /**
  * @internal
  * What a raw query (`run`, `all`, `get`, `values`) gives: the runtime's raw builder, which runs the prepared query
  * with it's `method` when awaited or yielded. Sync drivers' databases override it to run the query right away
  */
  wrapRaw(prepared, sequel, builtQuery, _method) {
    return new this.builders.raw(prepared, sequel, builtQuery);
  }
  rawQuery(query, mode, method) {
    let sequel = typeof query == "string" ? sql.raw(query) : query.getSQL(), builtQuery = this.dialect.sqlToQuery(sequel), prepared = this.session.prepareQuery(builtQuery, mode, !1, method);
    return this.wrapRaw(prepared, sequel, builtQuery, method);
  }
  buildSelect(fields, distinct, withList) {
    return new SQLiteSelectBuilder({
      fields: fields ?? void 0,
      session: this.session,
      dialect: this.dialect,
      withList,
      distinct
    }, this.builders.select);
  }
  buildUpdate(table, withList) {
    return new SQLiteUpdateBuilder(table, this.session, this.dialect, withList, this.builders.update);
  }
  buildInsert(into, columns, withList) {
    return new SQLiteInsertBuilder(into, this.session, this.dialect, withList, columns.length ? columns : void 0, this.builders.insert);
  }
  buildDelete(from, withList) {
    return new this.builders.delete(from, this.session, this.dialect, withList);
  }
};

// quick-start/node_modules/drizzle-orm/query-promise.js
var QueryPromise = class {
  static [entityKind] = "QueryPromise";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  [Symbol.toStringTag] = "QueryPromise";
  catch(onRejected) {
    return this.then(void 0, onRejected);
  }
  finally(onFinally) {
    return this.then((value) => (onFinally?.(), value), (reason) => {
      throw onFinally?.(), reason;
    });
  }
  then(onFulfilled, onRejected) {
    return this.execute().then(onFulfilled, onRejected);
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/query-builders/count.js
var SQLiteCountBuilder = class SQLiteCountBuilder2 extends SQL {
  countConfig;
  static [entityKind] = "SQLiteCountBuilder";
  dialect;
  session;
  static buildCount(source, filters, parens) {
    let where = sql` where ${filters}`.if(filters), query = sql`select count(*) from ${source}${where}`;
    return parens ? sql`(${query})` : query;
  }
  constructor(countConfig) {
    super(SQLiteCountBuilder2.buildCount(countConfig.source, countConfig.filters, !0).queryChunks), this.countConfig = countConfig, this.dialect = countConfig.dialect, this.session = countConfig.session, this.mapWith((e) => typeof e == "number" ? e : Number(e ?? 0));
  }
  executableSql;
  build() {
    if (!this.executableSql) {
      let { source, filters } = this.countConfig;
      this.executableSql = SQLiteCountBuilder2.buildCount(source, filters);
    }
    return this.dialect.sqlToQuery(this.executableSql);
  }
  /** @internal */
  _prepare() {
    return this.session.prepareQuery(this.build(), "arrays", !1, "all", (rows) => {
      let v = rows[0]?.[0];
      return typeof v == "number" ? v : v ? Number(v) : 0;
    });
  }
  /** Runs the count: the runtime's builder narrows the return type */
  execute(placeholderValues) {
    return this._prepare().execute(placeholderValues);
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/async/count.js
var SQLiteAsyncCountBuilder = class extends SQLiteCountBuilder {
  static [entityKind] = "SQLiteAsyncCountBuilder";
  /** @internal The count as the driver gives it: a Promise from async drivers, an `ExecuteResultSync` from sync ones */
  executeRaw(placeholderValues) {
    return this._prepare().execute(placeholderValues);
  }
  async execute(placeholderValues) {
    return await this.executeRaw(placeholderValues);
  }
};
applyMixins(SQLiteAsyncCountBuilder, [QueryPromise]);
var SQLiteSyncCountBuilder = class extends SQLiteAsyncCountBuilder {
  static [entityKind] = "SQLiteSyncCountBuilder";
  sync(placeholderValues) {
    return this.executeRaw(placeholderValues).sync();
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/query-builders/runnable.js
var SQLiteRunnableQuery = class {
  static [entityKind] = "SQLiteRunnableQuery";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  prepare() {
    return this._prepare(!0);
  }
  run(placeholderValues) {
    return this._prepare().run(placeholderValues);
  }
  all(placeholderValues) {
    return this._prepare().all(placeholderValues);
  }
  get(placeholderValues) {
    return this._prepare().get(placeholderValues);
  }
  values(placeholderValues) {
    return this._prepare().values(placeholderValues);
  }
  execute(placeholderValues) {
    return this._prepare().execute(placeholderValues);
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/async/runnable.js
var SQLiteAsyncRunnableQuery = class {
  static [entityKind] = "SQLiteAsyncRunnableQuery";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  async execute(placeholderValues) {
    return this._prepare().execute(placeholderValues);
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/async/query.js
var SQLiteAsyncRelationalQuery = class extends SQLiteRelationalQuery {
  static [entityKind] = "SQLiteAsyncRelationalQueryV2";
}, SQLiteSyncRelationalQuery = class extends SQLiteAsyncRelationalQuery {
  static [entityKind] = "SQLiteSyncRelationalQueryV2";
  sync(placeholderValues) {
    return this._prepare().execute(placeholderValues).sync();
  }
};
applyMixins(SQLiteAsyncRelationalQuery, [
  QueryPromise,
  SQLiteRunnableQuery,
  SQLiteAsyncRunnableQuery
]);

// quick-start/node_modules/drizzle-orm/sqlite-core/query-builders/delete.js
var SQLiteDeleteBase = class {
  table;
  session;
  dialect;
  static [entityKind] = "SQLiteDelete";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  config;
  constructor(table, session, dialect, withList) {
    this.table = table, this.session = session, this.dialect = dialect, this.config = {
      table,
      withList
    };
  }
  /**
  * Adds a `where` clause to the query.
  *
  * Calling this method will delete only those rows that fulfill a specified condition.
  *
  * See docs: {@link https://orm.drizzle.team/docs/delete}
  *
  * @param where the `where` clause.
  *
  * @example
  * You can use conditional operators and `sql function` to filter the rows to be deleted.
  *
  * ```ts
  * // Delete all cars with green color
  * db.delete(cars).where(eq(cars.color, 'green'));
  * // or
  * db.delete(cars).where(sql`${cars.color} = 'green'`)
  * ```
  *
  * You can logically combine conditional operators with `and()` and `or()` operators:
  *
  * ```ts
  * // Delete all BMW cars with a green color
  * db.delete(cars).where(and(eq(cars.color, 'green'), eq(cars.brand, 'BMW')));
  *
  * // Delete all cars with the green or blue color
  * db.delete(cars).where(or(eq(cars.color, 'green'), eq(cars.color, 'blue')));
  * ```
  */
  where(where) {
    return this.config.where = where, this;
  }
  orderBy(...columns) {
    if (typeof columns[0] == "function") {
      let orderBy = columns[0](new Proxy(this.config.table[Table.Symbol.Columns], new SelectionProxyHandler({
        sqlAliasedBehavior: "alias",
        sqlBehavior: "sql"
      }))), orderByArray = Array.isArray(orderBy) ? orderBy : [orderBy];
      this.config.orderBy = orderByArray;
    } else {
      let orderByArray = columns;
      this.config.orderBy = orderByArray;
    }
    return this;
  }
  limit(limit) {
    return this.config.limit = limit, this;
  }
  returning(fields = this.table[SQLiteTable.Symbol.Columns]) {
    return this.config.returning = orderSelectedFields(fields, void 0, this.dialect.codecs), this;
  }
  getSQL() {
    return this.dialect.buildDeleteQuery(this.config);
  }
  toSQL() {
    return this.dialect.sqlToQuery(this.getSQL());
  }
  $dynamic() {
    return this;
  }
  /**
  * Prepares the query on the session, for every runtime. The runtime's builder narrows the return type.
  *
  * @internal
  */
  _prepare(prepare = !1) {
    return this.session.prepareQuery(this.dialect.sqlToQuery(this.getSQL()), "arrays", prepare, this.config.returning ? "all" : "run", this.config.returning ? this.dialect.mapperGenerators.rows(this.config.returning, void 0) : void 0);
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/async/delete.js
var SQLiteAsyncDeleteBase = class extends SQLiteDeleteBase {
  static [entityKind] = "SQLiteAsyncDelete";
};
applyMixins(SQLiteAsyncDeleteBase, [
  QueryPromise,
  SQLiteRunnableQuery,
  SQLiteAsyncRunnableQuery
]);

// quick-start/node_modules/drizzle-orm/sqlite-core/async/insert.js
var SQLiteAsyncInsertBase = class extends SQLiteInsertBase {
  static [entityKind] = "SQLiteAsyncInsert";
};
applyMixins(SQLiteAsyncInsertBase, [
  QueryPromise,
  SQLiteRunnableQuery,
  SQLiteAsyncRunnableQuery
]);

// quick-start/node_modules/drizzle-orm/sqlite-core/query-builders/raw.js
var SQLiteRaw = class {
  prepared;
  sql;
  query;
  static [entityKind] = "SQLiteRaw";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(prepared, sql2, query) {
    this.prepared = prepared, this.sql = sql2, this.query = query;
  }
  getSQL() {
    return this.sql;
  }
  getQuery() {
    return this.query;
  }
  /** @internal */
  _prepare() {
    return this.prepared;
  }
  /** Runs the query: the runtime's builder narrows the return type */
  execute(placeholderValues) {
    return this.prepared.execute(placeholderValues);
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/async/raw.js
var SQLiteAsyncRaw = class extends SQLiteRaw {
  static [entityKind] = "SQLiteAsyncRaw";
  execute(placeholderValues) {
    return this.prepared.execute(placeholderValues);
  }
};
applyMixins(SQLiteAsyncRaw, [QueryPromise]);

// quick-start/node_modules/drizzle-orm/sqlite-core/async/select.js
var SQLiteAsyncSelectBase = class extends SQLiteSelectBase {
  static [entityKind] = "SQLiteAsyncSelect";
};
applyMixins(SQLiteAsyncSelectBase, [
  QueryPromise,
  SQLiteRunnableQuery,
  SQLiteAsyncRunnableQuery
]);

// quick-start/node_modules/drizzle-orm/sqlite-core/async/update.js
var SQLiteAsyncUpdateBase = class extends SQLiteUpdateBase {
  static [entityKind] = "SQLiteAsyncUpdate";
};
applyMixins(SQLiteAsyncUpdateBase, [
  QueryPromise,
  SQLiteRunnableQuery,
  SQLiteAsyncRunnableQuery
]);

// quick-start/node_modules/drizzle-orm/sqlite-core/async/db.js
var sqliteAsyncBuilders = {
  select: SQLiteAsyncSelectBase,
  insert: SQLiteAsyncInsertBase,
  update: SQLiteAsyncUpdateBase,
  delete: SQLiteAsyncDeleteBase,
  count: SQLiteAsyncCountBuilder,
  raw: SQLiteAsyncRaw,
  relationalQuery: SQLiteAsyncRelationalQuery
}, sqliteSyncBuilders = {
  ...sqliteAsyncBuilders,
  count: SQLiteSyncCountBuilder,
  relationalQuery: SQLiteSyncRelationalQuery
}, SQLiteAsyncDatabase = class extends SQLiteDatabase {
  resultKind;
  static [entityKind] = "BaseSQLiteDatabase";
  constructor(resultKind, dialect, session, relations, forbidJsonb) {
    super(resultKind === "sync" ? sqliteSyncBuilders : sqliteAsyncBuilders, resultKind, dialect, session, relations, forbidJsonb), this.resultKind = resultKind, this._.resultKind = resultKind;
  }
  /** @internal Sync drivers run raw queries right away */
  wrapRaw(prepared, sequel, builtQuery, method) {
    return this.resultKind === "async" ? super.wrapRaw(prepared, sequel, builtQuery, method) : prepared[method]();
  }
  transaction(transaction, config) {
    return this.session.transaction(transaction, config);
  }
};

// quick-start/node_modules/drizzle-orm/runtime/core.js
var tracedSpan = (name, attributes, body) => tracer.startActiveSpan(name, (span) => (attributes && span?.setAttributes(attributes), body()));
function executePreparedQuery(runtime, query, logger, paramsInErrors, placeholderValues, run, mapRows) {
  return runtime.suspend(() => {
    let sql2 = query._sql ? query._sql.join(" ") : query.sql, params = query.params.length === 0 ? query.params : fillPlaceholders(query.params, placeholderValues ?? {}), onError = (e) => runtime.queryError(sql2, paramsInErrors ? params : void 0, e), span = runtime.span;
    if (!span) return runtime.chain(runtime.detach(() => logger.logQuery(sql2, params)), () => {
      let rows = runtime.attempt(() => run(params), onError);
      return mapRows ? runtime.chain(rows, mapRows) : rows;
    });
    let attributes = {
      "drizzle.query.text": sql2,
      "drizzle.query.params": JSON.stringify(params)
    };
    return span("drizzle.execute", attributes, () => runtime.chain(runtime.detach(() => logger.logQuery(sql2, params)), () => {
      let rows = span("drizzle.driver.execute", attributes, () => runtime.attempt(() => run(params), onError));
      return mapRows ? runtime.chain(rows, (rows2) => span("drizzle.mapResponse", void 0, () => runtime.suspend(() => mapRows(rows2)))) : rows;
    }));
  });
}

// quick-start/node_modules/drizzle-orm/runtime/async.js
var isThenable = (value) => value !== null && typeof value == "object" && typeof value.then == "function", asyncQueryRuntime = {
  suspend(body) {
    try {
      return body();
    } catch (e) {
      return Promise.reject(e);
    }
  },
  chain: (first, next) => isThenable(first) ? first.then(next) : next(first),
  detach: (work) => {
    work();
  },
  attempt(run, onError) {
    let query;
    try {
      query = run();
    } catch (e) {
      return Promise.reject(onError(e));
    }
    return query.then(void 0, (e) => {
      throw onError(e);
    });
  },
  queryError: (query, params, cause) => new DrizzleQueryError(query, params, cause)
}, tracedAsyncQueryRuntime = {
  ...asyncQueryRuntime,
  span: hasTelemetry ? tracedSpan : void 0
};

// quick-start/node_modules/drizzle-orm/runtime/sync.js
var syncQueryRuntime = {
  suspend: (body) => body(),
  chain: (first, next) => next(first),
  detach: (work) => work(),
  attempt(run, onError) {
    try {
      return run();
    } catch (e) {
      throw onError(e);
    }
  },
  queryError: (query, params, cause) => new DrizzleQueryError(query, params, cause)
};

// quick-start/node_modules/drizzle-orm/sqlite-core/session.js
var SQLitePreparedQuery = class {
  executors;
  query;
  mode;
  logger;
  paramsInErrors;
  static [entityKind] = "SQLiteBasePreparedQuery";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  /** @internal */
  mapper;
  /** @internal */
  executeMethod;
  constructor(executeMethod, executors, query, mapper, mode, logger, paramsInErrors) {
    this.executors = executors, this.query = query, this.mode = mode, this.logger = logger, this.paramsInErrors = paramsInErrors, this.mapper = mapper, this.executeMethod = executeMethod;
  }
  getQuery() {
    return this.query;
  }
  run(placeholderValues) {
    let { executors } = this;
    return executePreparedQuery(this.runtime, this.query, this.logger, this.paramsInErrors, placeholderValues, (params) => executors.run(params), void 0);
  }
  all(placeholderValues) {
    let { executors } = this;
    return executePreparedQuery(this.runtime, this.query, this.logger, this.paramsInErrors, placeholderValues, (params) => executors.all(params), this.mapper);
  }
  get(placeholderValues) {
    let { executors, mapper } = this;
    return executePreparedQuery(this.runtime, this.query, this.logger, this.paramsInErrors, placeholderValues, (params) => executors.get(params), (row) => row ? mapper ? mapper([row])[0] : row : void 0);
  }
  values(placeholderValues) {
    let { executors } = this;
    return executePreparedQuery(this.runtime, this.query, this.logger, this.paramsInErrors, placeholderValues, (params) => executors.all(params), void 0);
  }
  execute(placeholderValues) {
    return this[this.executeMethod](placeholderValues);
  }
}, SQLiteSession = class {
  dialect;
  static [entityKind] = "SQLiteSession";
  static [Symbol.hasInstance](value) {
    return is(value, this);
  }
  constructor(dialect) {
    this.dialect = dialect;
  }
  run(query) {
    return this.prepareQuery(this.dialect.sqlToQuery(query), "raw", !1, "run").run();
  }
  objects(query) {
    return this.prepareQuery(this.dialect.sqlToQuery(query), "objects", !1, "all").all();
  }
  object(query) {
    return this.prepareQuery(this.dialect.sqlToQuery(query), "objects", !1, "get").get();
  }
  arrays(query) {
    return this.prepareQuery(this.dialect.sqlToQuery(query), "arrays", !1, "all").all();
  }
  array(query) {
    return this.prepareQuery(this.dialect.sqlToQuery(query), "arrays", !1, "get").get();
  }
};

// quick-start/node_modules/drizzle-orm/sqlite-core/async/session.js
var ExecuteResultSync = class extends QueryPromise {
  resultCb;
  static [entityKind] = "ExecuteResultSync";
  constructor(resultCb) {
    super(), this.resultCb = resultCb;
  }
  async execute() {
    return this.resultCb();
  }
  sync() {
    return this.resultCb();
  }
}, SQLiteAsyncPreparedQuery = class extends SQLitePreparedQuery {
  resultKind;
  static [entityKind] = "SQLiteAsyncPreparedQuery";
  /** @internal Sync drivers' queries run as plain values, async drivers' as Promises */
  get runtime() {
    return this.resultKind === "sync" ? syncQueryRuntime : asyncQueryRuntime;
  }
  constructor(resultKind, executeMethod = "all", executors, query, mapper, mode, logger, paramsInErrors) {
    super(executeMethod, executors, query, mapper, mode, logger, paramsInErrors), this.resultKind = resultKind;
  }
  execute(placeholderValues) {
    return this.resultKind === "async" ? this[this.executeMethod](placeholderValues) : new ExecuteResultSync(() => this[this.executeMethod](placeholderValues));
  }
}, SQLiteAsyncSession = class extends SQLiteSession {
  resultKind;
  static [entityKind] = "SQLiteAsyncSession";
  /** @internal Sync drivers' queries run as plain values, async drivers' as Promises */
  get runtime() {
    return this.resultKind === "sync" ? syncQueryRuntime : asyncQueryRuntime;
  }
  constructor(dialect, resultKind) {
    super(dialect), this.resultKind = resultKind;
  }
}, SQLiteAsyncTransaction = class extends SQLiteAsyncDatabase {
  nestedIndex;
  static [entityKind] = "SQLiteAsyncTransaction";
  constructor(resultType, dialect, session, relations, nestedIndex = 0, forbidJsonb) {
    super(resultType, dialect, session, relations, forbidJsonb), this.nestedIndex = nestedIndex;
  }
  rollback() {
    throw new TransactionRollbackError();
  }
};

// quick-start/node_modules/drizzle-orm/node-sqlite/session.js
var NodeSQLiteSession = class extends SQLiteAsyncSession {
  client;
  relations;
  options;
  static [entityKind] = "SQLJsSession";
  logger;
  constructor(client, dialect, relations, options = {}) {
    super(dialect, "sync"), this.client = client, this.relations = relations, this.options = options, this.logger = options.logger ?? new NoopLogger();
  }
  prepareQuery(query, mode, _prepare, executeMethod, mapper) {
    let stmt;
    try {
      stmt = this.client.prepare(query.sql), mapper && stmt.setReadBigInts(!0);
    } catch (e) {
      throw new DrizzleQueryError(query.sql, this.options.paramsInErrors ? query.params : void 0, e);
    }
    return new SQLiteAsyncPreparedQuery("sync", executeMethod, {
      all: (params) => {
        stmt.setReturnArrays(mode === "arrays");
        let res = stmt.all(...params);
        return mode === "objects" ? res.map((row) => ({ ...row })) : res;
      },
      get: (params) => {
        stmt.setReturnArrays(mode === "arrays");
        let res = stmt.get(...params);
        return res && mode === "objects" ? { ...res } : res;
      },
      run: (params) => (stmt.setReturnArrays(!1), stmt.run(...params))
    }, query, mapper, mode, this.logger, this.options.paramsInErrors);
  }
  transaction(transaction, config = {}) {
    if (config?.behavior === "concurrent") throw new Error("Concurrent transactions are not supported by driver");
    let tx = new NodeSQLiteTransaction("sync", this.dialect, this, this.relations);
    this.run(sql.raw(`begin${config.behavior ? ` ${config.behavior}` : ""}`));
    try {
      let result = transaction(tx);
      return this.run(sql`commit`), result;
    } catch (err) {
      try {
        this.run(sql`rollback`);
      } catch {
      }
      throw err;
    }
  }
}, NodeSQLiteTransaction = class NodeSQLiteTransaction2 extends SQLiteAsyncTransaction {
  static [entityKind] = "SQLJsTransaction";
  transaction(transaction) {
    let savepointName = `sp${this.nestedIndex + 1}`, tx = new NodeSQLiteTransaction2("sync", this.dialect, this.session, this._.relations, this.nestedIndex + 1);
    tx.run(sql.raw(`savepoint ${savepointName}`));
    try {
      let result = transaction(tx);
      return tx.run(sql.raw(`release savepoint ${savepointName}`)), result;
    } catch (err) {
      try {
        tx.run(sql.raw(`rollback to savepoint ${savepointName}`));
      } catch {
      }
      throw err;
    }
  }
};

// quick-start/node_modules/drizzle-orm/node-sqlite/driver.js
var import_node_sqlite = require("node:sqlite"), NodeSQLiteDatabase = class extends SQLiteAsyncDatabase {
  static [entityKind] = "NodeSQLiteDatabase";
};
function construct(client, config = {}) {
  let dialect = new SQLiteDialect({
    codecs: config.codecs ?? nodeSQLiteCodecs,
    useJitMappers: jitCompatCheck(config.jit)
  }), logger;
  config.logger === !0 ? logger = new DefaultLogger() : config.logger !== !1 && (logger = config.logger);
  let relations = config.relations ?? {}, db = new NodeSQLiteDatabase("sync", dialect, new NodeSQLiteSession(client, dialect, relations, {
    logger,
    paramsInErrors: config.paramsInErrors
  }), relations);
  return db.$client = client, db;
}
function drizzle(...params) {
  if (params[0] === void 0 || typeof params[0] == "string") return construct(params[0] === void 0 ? new import_node_sqlite.DatabaseSync(":memory:") : new import_node_sqlite.DatabaseSync(params[0]), params[1]);
  let { connection, client, ...config } = params[0];
  if (client) return construct(client, config);
  if (typeof connection == "object") {
    let { path, ...options } = connection;
    return construct(new import_node_sqlite.DatabaseSync(path ?? ":memory:", options), config);
  }
  return construct(new import_node_sqlite.DatabaseSync(connection ?? ":memory:"), config);
}
(function(_drizzle) {
  function mock(config) {
    return construct({}, config);
  }
  _drizzle.mock = mock;
})(drizzle || (drizzle = {}));
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  desc,
  drizzle,
  integer,
  sqliteTable,
  text
});
