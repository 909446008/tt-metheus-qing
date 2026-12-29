var Z = typeof globalThis < "u" ? globalThis : typeof window < "u" ? window : typeof global < "u" ? global : typeof self < "u" ? self : {};
function sr(E) {
  return E && E.__esModule && Object.prototype.hasOwnProperty.call(E, "default") ? E.default : E;
}
function fr(E) {
  if (Object.prototype.hasOwnProperty.call(E, "__esModule")) return E;
  var q = E.default;
  if (typeof q == "function") {
    var w = function y() {
      return this instanceof y ? Reflect.construct(q, arguments, this.constructor) : q.apply(this, arguments);
    };
    w.prototype = q.prototype;
  } else w = {};
  return Object.defineProperty(w, "__esModule", { value: !0 }), Object.keys(E).forEach(function(y) {
    var C = Object.getOwnPropertyDescriptor(E, y);
    Object.defineProperty(w, y, C.get ? C : {
      enumerable: !0,
      get: function() {
        return E[y];
      }
    });
  }), w;
}
var I = { exports: {} };
function ur(E) {
  throw new Error('Could not dynamically require "' + E + '". Please configure the dynamicRequireTargets or/and ignoreDynamicRequires option of @rollup/plugin-commonjs appropriately for this require call to work.');
}
var M = { exports: {} };
const vr = {}, hr = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.defineProperty({
  __proto__: null,
  default: vr
}, Symbol.toStringTag, { value: "Module" })), dr = /* @__PURE__ */ fr(hr);
var lr = M.exports, J;
function T() {
  return J || (J = 1, (function(E, q) {
    (function(w, y) {
      E.exports = y();
    })(lr, function() {
      var w = w || (function(y, C) {
        var k;
        if (typeof window < "u" && window.crypto && (k = window.crypto), typeof self < "u" && self.crypto && (k = self.crypto), typeof globalThis < "u" && globalThis.crypto && (k = globalThis.crypto), !k && typeof window < "u" && window.msCrypto && (k = window.msCrypto), !k && typeof Z < "u" && Z.crypto && (k = Z.crypto), !k && typeof ur == "function")
          try {
            k = dr;
          } catch {
          }
        var F = function() {
          if (k) {
            if (typeof k.getRandomValues == "function")
              try {
                return k.getRandomValues(new Uint32Array(1))[0];
              } catch {
              }
            if (typeof k.randomBytes == "function")
              try {
                return k.randomBytes(4).readInt32LE();
              } catch {
              }
          }
          throw new Error("Native crypto module could not be used to get secure random number.");
        }, A = Object.create || /* @__PURE__ */ (function() {
          function t() {
          }
          return function(r) {
            var a;
            return t.prototype = r, a = new t(), t.prototype = null, a;
          };
        })(), D = {}, n = D.lib = {}, m = n.Base = /* @__PURE__ */ (function() {
          return {
            /**
             * Creates a new object that inherits from this object.
             *
             * @param {Object} overrides Properties to copy into the new object.
             *
             * @return {Object} The new object.
             *
             * @static
             *
             * @example
             *
             *     var MyType = CryptoJS.lib.Base.extend({
             *         field: 'value',
             *
             *         method: function () {
             *         }
             *     });
             */
            extend: function(t) {
              var r = A(this);
              return t && r.mixIn(t), (!r.hasOwnProperty("init") || this.init === r.init) && (r.init = function() {
                r.$super.init.apply(this, arguments);
              }), r.init.prototype = r, r.$super = this, r;
            },
            /**
             * Extends this object and runs the init method.
             * Arguments to create() will be passed to init().
             *
             * @return {Object} The new object.
             *
             * @static
             *
             * @example
             *
             *     var instance = MyType.create();
             */
            create: function() {
              var t = this.extend();
              return t.init.apply(t, arguments), t;
            },
            /**
             * Initializes a newly created object.
             * Override this method to add some logic when your objects are created.
             *
             * @example
             *
             *     var MyType = CryptoJS.lib.Base.extend({
             *         init: function () {
             *             // ...
             *         }
             *     });
             */
            init: function() {
            },
            /**
             * Copies properties into this object.
             *
             * @param {Object} properties The properties to mix in.
             *
             * @example
             *
             *     MyType.mixIn({
             *         field: 'value'
             *     });
             */
            mixIn: function(t) {
              for (var r in t)
                t.hasOwnProperty(r) && (this[r] = t[r]);
              t.hasOwnProperty("toString") && (this.toString = t.toString);
            },
            /**
             * Creates a copy of this object.
             *
             * @return {Object} The clone.
             *
             * @example
             *
             *     var clone = instance.clone();
             */
            clone: function() {
              return this.init.prototype.extend(this);
            }
          };
        })(), g = n.WordArray = m.extend({
          /**
           * Initializes a newly created word array.
           *
           * @param {Array} words (Optional) An array of 32-bit words.
           * @param {number} sigBytes (Optional) The number of significant bytes in the words.
           *
           * @example
           *
           *     var wordArray = CryptoJS.lib.WordArray.create();
           *     var wordArray = CryptoJS.lib.WordArray.create([0x00010203, 0x04050607]);
           *     var wordArray = CryptoJS.lib.WordArray.create([0x00010203, 0x04050607], 6);
           */
          init: function(t, r) {
            t = this.words = t || [], r != C ? this.sigBytes = r : this.sigBytes = t.length * 4;
          },
          /**
           * Converts this word array to a string.
           *
           * @param {Encoder} encoder (Optional) The encoding strategy to use. Default: CryptoJS.enc.Hex
           *
           * @return {string} The stringified word array.
           *
           * @example
           *
           *     var string = wordArray + '';
           *     var string = wordArray.toString();
           *     var string = wordArray.toString(CryptoJS.enc.Utf8);
           */
          toString: function(t) {
            return (t || l).stringify(this);
          },
          /**
           * Concatenates a word array to this word array.
           *
           * @param {WordArray} wordArray The word array to append.
           *
           * @return {WordArray} This word array.
           *
           * @example
           *
           *     wordArray1.concat(wordArray2);
           */
          concat: function(t) {
            var r = this.words, a = t.words, v = this.sigBytes, x = t.sigBytes;
            if (this.clamp(), v % 4)
              for (var b = 0; b < x; b++) {
                var W = a[b >>> 2] >>> 24 - b % 4 * 8 & 255;
                r[v + b >>> 2] |= W << 24 - (v + b) % 4 * 8;
              }
            else
              for (var P = 0; P < x; P += 4)
                r[v + P >>> 2] = a[P >>> 2];
            return this.sigBytes += x, this;
          },
          /**
           * Removes insignificant bits.
           *
           * @example
           *
           *     wordArray.clamp();
           */
          clamp: function() {
            var t = this.words, r = this.sigBytes;
            t[r >>> 2] &= 4294967295 << 32 - r % 4 * 8, t.length = y.ceil(r / 4);
          },
          /**
           * Creates a copy of this word array.
           *
           * @return {WordArray} The clone.
           *
           * @example
           *
           *     var clone = wordArray.clone();
           */
          clone: function() {
            var t = m.clone.call(this);
            return t.words = this.words.slice(0), t;
          },
          /**
           * Creates a word array filled with random bytes.
           *
           * @param {number} nBytes The number of random bytes to generate.
           *
           * @return {WordArray} The random word array.
           *
           * @static
           *
           * @example
           *
           *     var wordArray = CryptoJS.lib.WordArray.random(16);
           */
          random: function(t) {
            for (var r = [], a = 0; a < t; a += 4)
              r.push(F());
            return new g.init(r, t);
          }
        }), h = D.enc = {}, l = h.Hex = {
          /**
           * Converts a word array to a hex string.
           *
           * @param {WordArray} wordArray The word array.
           *
           * @return {string} The hex string.
           *
           * @static
           *
           * @example
           *
           *     var hexString = CryptoJS.enc.Hex.stringify(wordArray);
           */
          stringify: function(t) {
            for (var r = t.words, a = t.sigBytes, v = [], x = 0; x < a; x++) {
              var b = r[x >>> 2] >>> 24 - x % 4 * 8 & 255;
              v.push((b >>> 4).toString(16)), v.push((b & 15).toString(16));
            }
            return v.join("");
          },
          /**
           * Converts a hex string to a word array.
           *
           * @param {string} hexStr The hex string.
           *
           * @return {WordArray} The word array.
           *
           * @static
           *
           * @example
           *
           *     var wordArray = CryptoJS.enc.Hex.parse(hexString);
           */
          parse: function(t) {
            for (var r = t.length, a = [], v = 0; v < r; v += 2)
              a[v >>> 3] |= parseInt(t.substr(v, 2), 16) << 24 - v % 8 * 4;
            return new g.init(a, r / 2);
          }
        }, B = h.Latin1 = {
          /**
           * Converts a word array to a Latin1 string.
           *
           * @param {WordArray} wordArray The word array.
           *
           * @return {string} The Latin1 string.
           *
           * @static
           *
           * @example
           *
           *     var latin1String = CryptoJS.enc.Latin1.stringify(wordArray);
           */
          stringify: function(t) {
            for (var r = t.words, a = t.sigBytes, v = [], x = 0; x < a; x++) {
              var b = r[x >>> 2] >>> 24 - x % 4 * 8 & 255;
              v.push(String.fromCharCode(b));
            }
            return v.join("");
          },
          /**
           * Converts a Latin1 string to a word array.
           *
           * @param {string} latin1Str The Latin1 string.
           *
           * @return {WordArray} The word array.
           *
           * @static
           *
           * @example
           *
           *     var wordArray = CryptoJS.enc.Latin1.parse(latin1String);
           */
          parse: function(t) {
            for (var r = t.length, a = [], v = 0; v < r; v++)
              a[v >>> 2] |= (t.charCodeAt(v) & 255) << 24 - v % 4 * 8;
            return new g.init(a, r);
          }
        }, p = h.Utf8 = {
          /**
           * Converts a word array to a UTF-8 string.
           *
           * @param {WordArray} wordArray The word array.
           *
           * @return {string} The UTF-8 string.
           *
           * @static
           *
           * @example
           *
           *     var utf8String = CryptoJS.enc.Utf8.stringify(wordArray);
           */
          stringify: function(t) {
            try {
              return decodeURIComponent(escape(B.stringify(t)));
            } catch {
              throw new Error("Malformed UTF-8 data");
            }
          },
          /**
           * Converts a UTF-8 string to a word array.
           *
           * @param {string} utf8Str The UTF-8 string.
           *
           * @return {WordArray} The word array.
           *
           * @static
           *
           * @example
           *
           *     var wordArray = CryptoJS.enc.Utf8.parse(utf8String);
           */
          parse: function(t) {
            return B.parse(unescape(encodeURIComponent(t)));
          }
        }, _ = n.BufferedBlockAlgorithm = m.extend({
          /**
           * Resets this block algorithm's data buffer to its initial state.
           *
           * @example
           *
           *     bufferedBlockAlgorithm.reset();
           */
          reset: function() {
            this._data = new g.init(), this._nDataBytes = 0;
          },
          /**
           * Adds new data to this block algorithm's buffer.
           *
           * @param {WordArray|string} data The data to append. Strings are converted to a WordArray using UTF-8.
           *
           * @example
           *
           *     bufferedBlockAlgorithm._append('data');
           *     bufferedBlockAlgorithm._append(wordArray);
           */
          _append: function(t) {
            typeof t == "string" && (t = p.parse(t)), this._data.concat(t), this._nDataBytes += t.sigBytes;
          },
          /**
           * Processes available data blocks.
           *
           * This method invokes _doProcessBlock(offset), which must be implemented by a concrete subtype.
           *
           * @param {boolean} doFlush Whether all blocks and partial blocks should be processed.
           *
           * @return {WordArray} The processed data.
           *
           * @example
           *
           *     var processedData = bufferedBlockAlgorithm._process();
           *     var processedData = bufferedBlockAlgorithm._process(!!'flush');
           */
          _process: function(t) {
            var r, a = this._data, v = a.words, x = a.sigBytes, b = this.blockSize, W = b * 4, P = x / W;
            t ? P = y.ceil(P) : P = y.max((P | 0) - this._minBufferSize, 0);
            var e = P * b, i = y.min(e * 4, x);
            if (e) {
              for (var d = 0; d < e; d += b)
                this._doProcessBlock(v, d);
              r = v.splice(0, e), a.sigBytes -= i;
            }
            return new g.init(r, i);
          },
          /**
           * Creates a copy of this object.
           *
           * @return {Object} The clone.
           *
           * @example
           *
           *     var clone = bufferedBlockAlgorithm.clone();
           */
          clone: function() {
            var t = m.clone.call(this);
            return t._data = this._data.clone(), t;
          },
          _minBufferSize: 0
        });
        n.Hasher = _.extend({
          /**
           * Configuration options.
           */
          cfg: m.extend(),
          /**
           * Initializes a newly created hasher.
           *
           * @param {Object} cfg (Optional) The configuration options to use for this hash computation.
           *
           * @example
           *
           *     var hasher = CryptoJS.algo.SHA256.create();
           */
          init: function(t) {
            this.cfg = this.cfg.extend(t), this.reset();
          },
          /**
           * Resets this hasher to its initial state.
           *
           * @example
           *
           *     hasher.reset();
           */
          reset: function() {
            _.reset.call(this), this._doReset();
          },
          /**
           * Updates this hasher with a message.
           *
           * @param {WordArray|string} messageUpdate The message to append.
           *
           * @return {Hasher} This hasher.
           *
           * @example
           *
           *     hasher.update('message');
           *     hasher.update(wordArray);
           */
          update: function(t) {
            return this._append(t), this._process(), this;
          },
          /**
           * Finalizes the hash computation.
           * Note that the finalize operation is effectively a destructive, read-once operation.
           *
           * @param {WordArray|string} messageUpdate (Optional) A final message update.
           *
           * @return {WordArray} The hash.
           *
           * @example
           *
           *     var hash = hasher.finalize();
           *     var hash = hasher.finalize('message');
           *     var hash = hasher.finalize(wordArray);
           */
          finalize: function(t) {
            t && this._append(t);
            var r = this._doFinalize();
            return r;
          },
          blockSize: 16,
          /**
           * Creates a shortcut function to a hasher's object interface.
           *
           * @param {Hasher} hasher The hasher to create a helper for.
           *
           * @return {Function} The shortcut function.
           *
           * @static
           *
           * @example
           *
           *     var SHA256 = CryptoJS.lib.Hasher._createHelper(CryptoJS.algo.SHA256);
           */
          _createHelper: function(t) {
            return function(r, a) {
              return new t.init(a).finalize(r);
            };
          },
          /**
           * Creates a shortcut function to the HMAC's object interface.
           *
           * @param {Hasher} hasher The hasher to use in this HMAC helper.
           *
           * @return {Function} The shortcut function.
           *
           * @static
           *
           * @example
           *
           *     var HmacSHA256 = CryptoJS.lib.Hasher._createHmacHelper(CryptoJS.algo.SHA256);
           */
          _createHmacHelper: function(t) {
            return function(r, a) {
              return new H.HMAC.init(t, a).finalize(r);
            };
          }
        });
        var H = D.algo = {};
        return D;
      })(Math);
      return w;
    });
  })(M)), M.exports;
}
var N = { exports: {} }, pr = N.exports, X;
function xr() {
  return X || (X = 1, (function(E, q) {
    (function(w, y) {
      E.exports = y(T());
    })(pr, function(w) {
      return (function() {
        var y = w, C = y.lib, k = C.WordArray, F = y.enc;
        F.Base64 = {
          /**
           * Converts a word array to a Base64 string.
           *
           * @param {WordArray} wordArray The word array.
           *
           * @return {string} The Base64 string.
           *
           * @static
           *
           * @example
           *
           *     var base64String = CryptoJS.enc.Base64.stringify(wordArray);
           */
          stringify: function(D) {
            var n = D.words, m = D.sigBytes, g = this._map;
            D.clamp();
            for (var h = [], l = 0; l < m; l += 3)
              for (var B = n[l >>> 2] >>> 24 - l % 4 * 8 & 255, p = n[l + 1 >>> 2] >>> 24 - (l + 1) % 4 * 8 & 255, _ = n[l + 2 >>> 2] >>> 24 - (l + 2) % 4 * 8 & 255, H = B << 16 | p << 8 | _, t = 0; t < 4 && l + t * 0.75 < m; t++)
                h.push(g.charAt(H >>> 6 * (3 - t) & 63));
            var r = g.charAt(64);
            if (r)
              for (; h.length % 4; )
                h.push(r);
            return h.join("");
          },
          /**
           * Converts a Base64 string to a word array.
           *
           * @param {string} base64Str The Base64 string.
           *
           * @return {WordArray} The word array.
           *
           * @static
           *
           * @example
           *
           *     var wordArray = CryptoJS.enc.Base64.parse(base64String);
           */
          parse: function(D) {
            var n = D.length, m = this._map, g = this._reverseMap;
            if (!g) {
              g = this._reverseMap = [];
              for (var h = 0; h < m.length; h++)
                g[m.charCodeAt(h)] = h;
            }
            var l = m.charAt(64);
            if (l) {
              var B = D.indexOf(l);
              B !== -1 && (n = B);
            }
            return A(D, n, g);
          },
          _map: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/="
        };
        function A(D, n, m) {
          for (var g = [], h = 0, l = 0; l < n; l++)
            if (l % 4) {
              var B = m[D.charCodeAt(l - 1)] << l % 4 * 2, p = m[D.charCodeAt(l)] >>> 6 - l % 4 * 2, _ = B | p;
              g[h >>> 2] |= _ << 24 - h % 4 * 8, h++;
            }
          return k.create(g, h);
        }
      })(), w.enc.Base64;
    });
  })(N)), N.exports;
}
var U = { exports: {} }, _r = U.exports, rr;
function yr() {
  return rr || (rr = 1, (function(E, q) {
    (function(w, y) {
      E.exports = y(T());
    })(_r, function(w) {
      return (function(y) {
        var C = w, k = C.lib, F = k.WordArray, A = k.Hasher, D = C.algo, n = [];
        (function() {
          for (var p = 0; p < 64; p++)
            n[p] = y.abs(y.sin(p + 1)) * 4294967296 | 0;
        })();
        var m = D.MD5 = A.extend({
          _doReset: function() {
            this._hash = new F.init([
              1732584193,
              4023233417,
              2562383102,
              271733878
            ]);
          },
          _doProcessBlock: function(p, _) {
            for (var H = 0; H < 16; H++) {
              var t = _ + H, r = p[t];
              p[t] = (r << 8 | r >>> 24) & 16711935 | (r << 24 | r >>> 8) & 4278255360;
            }
            var a = this._hash.words, v = p[_ + 0], x = p[_ + 1], b = p[_ + 2], W = p[_ + 3], P = p[_ + 4], e = p[_ + 5], i = p[_ + 6], d = p[_ + 7], s = p[_ + 8], z = p[_ + 9], S = p[_ + 10], R = p[_ + 11], O = p[_ + 12], $ = p[_ + 13], K = p[_ + 14], L = p[_ + 15], o = a[0], c = a[1], f = a[2], u = a[3];
            o = g(o, c, f, u, v, 7, n[0]), u = g(u, o, c, f, x, 12, n[1]), f = g(f, u, o, c, b, 17, n[2]), c = g(c, f, u, o, W, 22, n[3]), o = g(o, c, f, u, P, 7, n[4]), u = g(u, o, c, f, e, 12, n[5]), f = g(f, u, o, c, i, 17, n[6]), c = g(c, f, u, o, d, 22, n[7]), o = g(o, c, f, u, s, 7, n[8]), u = g(u, o, c, f, z, 12, n[9]), f = g(f, u, o, c, S, 17, n[10]), c = g(c, f, u, o, R, 22, n[11]), o = g(o, c, f, u, O, 7, n[12]), u = g(u, o, c, f, $, 12, n[13]), f = g(f, u, o, c, K, 17, n[14]), c = g(c, f, u, o, L, 22, n[15]), o = h(o, c, f, u, x, 5, n[16]), u = h(u, o, c, f, i, 9, n[17]), f = h(f, u, o, c, R, 14, n[18]), c = h(c, f, u, o, v, 20, n[19]), o = h(o, c, f, u, e, 5, n[20]), u = h(u, o, c, f, S, 9, n[21]), f = h(f, u, o, c, L, 14, n[22]), c = h(c, f, u, o, P, 20, n[23]), o = h(o, c, f, u, z, 5, n[24]), u = h(u, o, c, f, K, 9, n[25]), f = h(f, u, o, c, W, 14, n[26]), c = h(c, f, u, o, s, 20, n[27]), o = h(o, c, f, u, $, 5, n[28]), u = h(u, o, c, f, b, 9, n[29]), f = h(f, u, o, c, d, 14, n[30]), c = h(c, f, u, o, O, 20, n[31]), o = l(o, c, f, u, e, 4, n[32]), u = l(u, o, c, f, s, 11, n[33]), f = l(f, u, o, c, R, 16, n[34]), c = l(c, f, u, o, K, 23, n[35]), o = l(o, c, f, u, x, 4, n[36]), u = l(u, o, c, f, P, 11, n[37]), f = l(f, u, o, c, d, 16, n[38]), c = l(c, f, u, o, S, 23, n[39]), o = l(o, c, f, u, $, 4, n[40]), u = l(u, o, c, f, v, 11, n[41]), f = l(f, u, o, c, W, 16, n[42]), c = l(c, f, u, o, i, 23, n[43]), o = l(o, c, f, u, z, 4, n[44]), u = l(u, o, c, f, O, 11, n[45]), f = l(f, u, o, c, L, 16, n[46]), c = l(c, f, u, o, b, 23, n[47]), o = B(o, c, f, u, v, 6, n[48]), u = B(u, o, c, f, d, 10, n[49]), f = B(f, u, o, c, K, 15, n[50]), c = B(c, f, u, o, e, 21, n[51]), o = B(o, c, f, u, O, 6, n[52]), u = B(u, o, c, f, W, 10, n[53]), f = B(f, u, o, c, S, 15, n[54]), c = B(c, f, u, o, x, 21, n[55]), o = B(o, c, f, u, s, 6, n[56]), u = B(u, o, c, f, L, 10, n[57]), f = B(f, u, o, c, i, 15, n[58]), c = B(c, f, u, o, $, 21, n[59]), o = B(o, c, f, u, P, 6, n[60]), u = B(u, o, c, f, R, 10, n[61]), f = B(f, u, o, c, b, 15, n[62]), c = B(c, f, u, o, z, 21, n[63]), a[0] = a[0] + o | 0, a[1] = a[1] + c | 0, a[2] = a[2] + f | 0, a[3] = a[3] + u | 0;
          },
          _doFinalize: function() {
            var p = this._data, _ = p.words, H = this._nDataBytes * 8, t = p.sigBytes * 8;
            _[t >>> 5] |= 128 << 24 - t % 32;
            var r = y.floor(H / 4294967296), a = H;
            _[(t + 64 >>> 9 << 4) + 15] = (r << 8 | r >>> 24) & 16711935 | (r << 24 | r >>> 8) & 4278255360, _[(t + 64 >>> 9 << 4) + 14] = (a << 8 | a >>> 24) & 16711935 | (a << 24 | a >>> 8) & 4278255360, p.sigBytes = (_.length + 1) * 4, this._process();
            for (var v = this._hash, x = v.words, b = 0; b < 4; b++) {
              var W = x[b];
              x[b] = (W << 8 | W >>> 24) & 16711935 | (W << 24 | W >>> 8) & 4278255360;
            }
            return v;
          },
          clone: function() {
            var p = A.clone.call(this);
            return p._hash = this._hash.clone(), p;
          }
        });
        function g(p, _, H, t, r, a, v) {
          var x = p + (_ & H | ~_ & t) + r + v;
          return (x << a | x >>> 32 - a) + _;
        }
        function h(p, _, H, t, r, a, v) {
          var x = p + (_ & t | H & ~t) + r + v;
          return (x << a | x >>> 32 - a) + _;
        }
        function l(p, _, H, t, r, a, v) {
          var x = p + (_ ^ H ^ t) + r + v;
          return (x << a | x >>> 32 - a) + _;
        }
        function B(p, _, H, t, r, a, v) {
          var x = p + (H ^ (_ | ~t)) + r + v;
          return (x << a | x >>> 32 - a) + _;
        }
        C.MD5 = A._createHelper(m), C.HmacMD5 = A._createHmacHelper(m);
      })(Math), w.MD5;
    });
  })(U)), U.exports;
}
var j = { exports: {} }, V = { exports: {} }, gr = V.exports, er;
function mr() {
  return er || (er = 1, (function(E, q) {
    (function(w, y) {
      E.exports = y(T());
    })(gr, function(w) {
      return (function() {
        var y = w, C = y.lib, k = C.WordArray, F = C.Hasher, A = y.algo, D = [], n = A.SHA1 = F.extend({
          _doReset: function() {
            this._hash = new k.init([
              1732584193,
              4023233417,
              2562383102,
              271733878,
              3285377520
            ]);
          },
          _doProcessBlock: function(m, g) {
            for (var h = this._hash.words, l = h[0], B = h[1], p = h[2], _ = h[3], H = h[4], t = 0; t < 80; t++) {
              if (t < 16)
                D[t] = m[g + t] | 0;
              else {
                var r = D[t - 3] ^ D[t - 8] ^ D[t - 14] ^ D[t - 16];
                D[t] = r << 1 | r >>> 31;
              }
              var a = (l << 5 | l >>> 27) + H + D[t];
              t < 20 ? a += (B & p | ~B & _) + 1518500249 : t < 40 ? a += (B ^ p ^ _) + 1859775393 : t < 60 ? a += (B & p | B & _ | p & _) - 1894007588 : a += (B ^ p ^ _) - 899497514, H = _, _ = p, p = B << 30 | B >>> 2, B = l, l = a;
            }
            h[0] = h[0] + l | 0, h[1] = h[1] + B | 0, h[2] = h[2] + p | 0, h[3] = h[3] + _ | 0, h[4] = h[4] + H | 0;
          },
          _doFinalize: function() {
            var m = this._data, g = m.words, h = this._nDataBytes * 8, l = m.sigBytes * 8;
            return g[l >>> 5] |= 128 << 24 - l % 32, g[(l + 64 >>> 9 << 4) + 14] = Math.floor(h / 4294967296), g[(l + 64 >>> 9 << 4) + 15] = h, m.sigBytes = g.length * 4, this._process(), this._hash;
          },
          clone: function() {
            var m = F.clone.call(this);
            return m._hash = this._hash.clone(), m;
          }
        });
        y.SHA1 = F._createHelper(n), y.HmacSHA1 = F._createHmacHelper(n);
      })(), w.SHA1;
    });
  })(V)), V.exports;
}
var G = { exports: {} }, Br = G.exports, tr;
function Cr() {
  return tr || (tr = 1, (function(E, q) {
    (function(w, y) {
      E.exports = y(T());
    })(Br, function(w) {
      (function() {
        var y = w, C = y.lib, k = C.Base, F = y.enc, A = F.Utf8, D = y.algo;
        D.HMAC = k.extend({
          /**
           * Initializes a newly created HMAC.
           *
           * @param {Hasher} hasher The hash algorithm to use.
           * @param {WordArray|string} key The secret key.
           *
           * @example
           *
           *     var hmacHasher = CryptoJS.algo.HMAC.create(CryptoJS.algo.SHA256, key);
           */
          init: function(n, m) {
            n = this._hasher = new n.init(), typeof m == "string" && (m = A.parse(m));
            var g = n.blockSize, h = g * 4;
            m.sigBytes > h && (m = n.finalize(m)), m.clamp();
            for (var l = this._oKey = m.clone(), B = this._iKey = m.clone(), p = l.words, _ = B.words, H = 0; H < g; H++)
              p[H] ^= 1549556828, _[H] ^= 909522486;
            l.sigBytes = B.sigBytes = h, this.reset();
          },
          /**
           * Resets this HMAC to its initial state.
           *
           * @example
           *
           *     hmacHasher.reset();
           */
          reset: function() {
            var n = this._hasher;
            n.reset(), n.update(this._iKey);
          },
          /**
           * Updates this HMAC with a message.
           *
           * @param {WordArray|string} messageUpdate The message to append.
           *
           * @return {HMAC} This HMAC instance.
           *
           * @example
           *
           *     hmacHasher.update('message');
           *     hmacHasher.update(wordArray);
           */
          update: function(n) {
            return this._hasher.update(n), this;
          },
          /**
           * Finalizes the HMAC computation.
           * Note that the finalize operation is effectively a destructive, read-once operation.
           *
           * @param {WordArray|string} messageUpdate (Optional) A final message update.
           *
           * @return {WordArray} The HMAC.
           *
           * @example
           *
           *     var hmac = hmacHasher.finalize();
           *     var hmac = hmacHasher.finalize('message');
           *     var hmac = hmacHasher.finalize(wordArray);
           */
          finalize: function(n) {
            var m = this._hasher, g = m.finalize(n);
            m.reset();
            var h = m.finalize(this._oKey.clone().concat(g));
            return h;
          }
        });
      })();
    });
  })(G)), G.exports;
}
var br = j.exports, nr;
function cr() {
  return nr || (nr = 1, (function(E, q) {
    (function(w, y, C) {
      E.exports = y(T(), mr(), Cr());
    })(br, function(w) {
      return (function() {
        var y = w, C = y.lib, k = C.Base, F = C.WordArray, A = y.algo, D = A.MD5, n = A.EvpKDF = k.extend({
          /**
           * Configuration options.
           *
           * @property {number} keySize The key size in words to generate. Default: 4 (128 bits)
           * @property {Hasher} hasher The hash algorithm to use. Default: MD5
           * @property {number} iterations The number of iterations to perform. Default: 1
           */
          cfg: k.extend({
            keySize: 128 / 32,
            hasher: D,
            iterations: 1
          }),
          /**
           * Initializes a newly created key derivation function.
           *
           * @param {Object} cfg (Optional) The configuration options to use for the derivation.
           *
           * @example
           *
           *     var kdf = CryptoJS.algo.EvpKDF.create();
           *     var kdf = CryptoJS.algo.EvpKDF.create({ keySize: 8 });
           *     var kdf = CryptoJS.algo.EvpKDF.create({ keySize: 8, iterations: 1000 });
           */
          init: function(m) {
            this.cfg = this.cfg.extend(m);
          },
          /**
           * Derives a key from a password.
           *
           * @param {WordArray|string} password The password.
           * @param {WordArray|string} salt A salt.
           *
           * @return {WordArray} The derived key.
           *
           * @example
           *
           *     var key = kdf.compute(password, salt);
           */
          compute: function(m, g) {
            for (var h, l = this.cfg, B = l.hasher.create(), p = F.create(), _ = p.words, H = l.keySize, t = l.iterations; _.length < H; ) {
              h && B.update(h), h = B.update(m).finalize(g), B.reset();
              for (var r = 1; r < t; r++)
                h = B.finalize(h), B.reset();
              p.concat(h);
            }
            return p.sigBytes = H * 4, p;
          }
        });
        y.EvpKDF = function(m, g, h) {
          return n.create(h).compute(m, g);
        };
      })(), w.EvpKDF;
    });
  })(j)), j.exports;
}
var Q = { exports: {} }, wr = Q.exports, ar;
function kr() {
  return ar || (ar = 1, (function(E, q) {
    (function(w, y, C) {
      E.exports = y(T(), cr());
    })(wr, function(w) {
      w.lib.Cipher || (function(y) {
        var C = w, k = C.lib, F = k.Base, A = k.WordArray, D = k.BufferedBlockAlgorithm, n = C.enc;
        n.Utf8;
        var m = n.Base64, g = C.algo, h = g.EvpKDF, l = k.Cipher = D.extend({
          /**
           * Configuration options.
           *
           * @property {WordArray} iv The IV to use for this operation.
           */
          cfg: F.extend(),
          /**
           * Creates this cipher in encryption mode.
           *
           * @param {WordArray} key The key.
           * @param {Object} cfg (Optional) The configuration options to use for this operation.
           *
           * @return {Cipher} A cipher instance.
           *
           * @static
           *
           * @example
           *
           *     var cipher = CryptoJS.algo.AES.createEncryptor(keyWordArray, { iv: ivWordArray });
           */
          createEncryptor: function(e, i) {
            return this.create(this._ENC_XFORM_MODE, e, i);
          },
          /**
           * Creates this cipher in decryption mode.
           *
           * @param {WordArray} key The key.
           * @param {Object} cfg (Optional) The configuration options to use for this operation.
           *
           * @return {Cipher} A cipher instance.
           *
           * @static
           *
           * @example
           *
           *     var cipher = CryptoJS.algo.AES.createDecryptor(keyWordArray, { iv: ivWordArray });
           */
          createDecryptor: function(e, i) {
            return this.create(this._DEC_XFORM_MODE, e, i);
          },
          /**
           * Initializes a newly created cipher.
           *
           * @param {number} xformMode Either the encryption or decryption transormation mode constant.
           * @param {WordArray} key The key.
           * @param {Object} cfg (Optional) The configuration options to use for this operation.
           *
           * @example
           *
           *     var cipher = CryptoJS.algo.AES.create(CryptoJS.algo.AES._ENC_XFORM_MODE, keyWordArray, { iv: ivWordArray });
           */
          init: function(e, i, d) {
            this.cfg = this.cfg.extend(d), this._xformMode = e, this._key = i, this.reset();
          },
          /**
           * Resets this cipher to its initial state.
           *
           * @example
           *
           *     cipher.reset();
           */
          reset: function() {
            D.reset.call(this), this._doReset();
          },
          /**
           * Adds data to be encrypted or decrypted.
           *
           * @param {WordArray|string} dataUpdate The data to encrypt or decrypt.
           *
           * @return {WordArray} The data after processing.
           *
           * @example
           *
           *     var encrypted = cipher.process('data');
           *     var encrypted = cipher.process(wordArray);
           */
          process: function(e) {
            return this._append(e), this._process();
          },
          /**
           * Finalizes the encryption or decryption process.
           * Note that the finalize operation is effectively a destructive, read-once operation.
           *
           * @param {WordArray|string} dataUpdate The final data to encrypt or decrypt.
           *
           * @return {WordArray} The data after final processing.
           *
           * @example
           *
           *     var encrypted = cipher.finalize();
           *     var encrypted = cipher.finalize('data');
           *     var encrypted = cipher.finalize(wordArray);
           */
          finalize: function(e) {
            e && this._append(e);
            var i = this._doFinalize();
            return i;
          },
          keySize: 128 / 32,
          ivSize: 128 / 32,
          _ENC_XFORM_MODE: 1,
          _DEC_XFORM_MODE: 2,
          /**
           * Creates shortcut functions to a cipher's object interface.
           *
           * @param {Cipher} cipher The cipher to create a helper for.
           *
           * @return {Object} An object with encrypt and decrypt shortcut functions.
           *
           * @static
           *
           * @example
           *
           *     var AES = CryptoJS.lib.Cipher._createHelper(CryptoJS.algo.AES);
           */
          _createHelper: /* @__PURE__ */ (function() {
            function e(i) {
              return typeof i == "string" ? P : x;
            }
            return function(i) {
              return {
                encrypt: function(d, s, z) {
                  return e(s).encrypt(i, d, s, z);
                },
                decrypt: function(d, s, z) {
                  return e(s).decrypt(i, d, s, z);
                }
              };
            };
          })()
        });
        k.StreamCipher = l.extend({
          _doFinalize: function() {
            var e = this._process(!0);
            return e;
          },
          blockSize: 1
        });
        var B = C.mode = {}, p = k.BlockCipherMode = F.extend({
          /**
           * Creates this mode for encryption.
           *
           * @param {Cipher} cipher A block cipher instance.
           * @param {Array} iv The IV words.
           *
           * @static
           *
           * @example
           *
           *     var mode = CryptoJS.mode.CBC.createEncryptor(cipher, iv.words);
           */
          createEncryptor: function(e, i) {
            return this.Encryptor.create(e, i);
          },
          /**
           * Creates this mode for decryption.
           *
           * @param {Cipher} cipher A block cipher instance.
           * @param {Array} iv The IV words.
           *
           * @static
           *
           * @example
           *
           *     var mode = CryptoJS.mode.CBC.createDecryptor(cipher, iv.words);
           */
          createDecryptor: function(e, i) {
            return this.Decryptor.create(e, i);
          },
          /**
           * Initializes a newly created mode.
           *
           * @param {Cipher} cipher A block cipher instance.
           * @param {Array} iv The IV words.
           *
           * @example
           *
           *     var mode = CryptoJS.mode.CBC.Encryptor.create(cipher, iv.words);
           */
          init: function(e, i) {
            this._cipher = e, this._iv = i;
          }
        }), _ = B.CBC = (function() {
          var e = p.extend();
          e.Encryptor = e.extend({
            /**
             * Processes the data block at offset.
             *
             * @param {Array} words The data words to operate on.
             * @param {number} offset The offset where the block starts.
             *
             * @example
             *
             *     mode.processBlock(data.words, offset);
             */
            processBlock: function(d, s) {
              var z = this._cipher, S = z.blockSize;
              i.call(this, d, s, S), z.encryptBlock(d, s), this._prevBlock = d.slice(s, s + S);
            }
          }), e.Decryptor = e.extend({
            /**
             * Processes the data block at offset.
             *
             * @param {Array} words The data words to operate on.
             * @param {number} offset The offset where the block starts.
             *
             * @example
             *
             *     mode.processBlock(data.words, offset);
             */
            processBlock: function(d, s) {
              var z = this._cipher, S = z.blockSize, R = d.slice(s, s + S);
              z.decryptBlock(d, s), i.call(this, d, s, S), this._prevBlock = R;
            }
          });
          function i(d, s, z) {
            var S, R = this._iv;
            R ? (S = R, this._iv = y) : S = this._prevBlock;
            for (var O = 0; O < z; O++)
              d[s + O] ^= S[O];
          }
          return e;
        })(), H = C.pad = {}, t = H.Pkcs7 = {
          /**
           * Pads data using the algorithm defined in PKCS #5/7.
           *
           * @param {WordArray} data The data to pad.
           * @param {number} blockSize The multiple that the data should be padded to.
           *
           * @static
           *
           * @example
           *
           *     CryptoJS.pad.Pkcs7.pad(wordArray, 4);
           */
          pad: function(e, i) {
            for (var d = i * 4, s = d - e.sigBytes % d, z = s << 24 | s << 16 | s << 8 | s, S = [], R = 0; R < s; R += 4)
              S.push(z);
            var O = A.create(S, s);
            e.concat(O);
          },
          /**
           * Unpads data that had been padded using the algorithm defined in PKCS #5/7.
           *
           * @param {WordArray} data The data to unpad.
           *
           * @static
           *
           * @example
           *
           *     CryptoJS.pad.Pkcs7.unpad(wordArray);
           */
          unpad: function(e) {
            var i = e.words[e.sigBytes - 1 >>> 2] & 255;
            e.sigBytes -= i;
          }
        };
        k.BlockCipher = l.extend({
          /**
           * Configuration options.
           *
           * @property {Mode} mode The block mode to use. Default: CBC
           * @property {Padding} padding The padding strategy to use. Default: Pkcs7
           */
          cfg: l.cfg.extend({
            mode: _,
            padding: t
          }),
          reset: function() {
            var e;
            l.reset.call(this);
            var i = this.cfg, d = i.iv, s = i.mode;
            this._xformMode == this._ENC_XFORM_MODE ? e = s.createEncryptor : (e = s.createDecryptor, this._minBufferSize = 1), this._mode && this._mode.__creator == e ? this._mode.init(this, d && d.words) : (this._mode = e.call(s, this, d && d.words), this._mode.__creator = e);
          },
          _doProcessBlock: function(e, i) {
            this._mode.processBlock(e, i);
          },
          _doFinalize: function() {
            var e, i = this.cfg.padding;
            return this._xformMode == this._ENC_XFORM_MODE ? (i.pad(this._data, this.blockSize), e = this._process(!0)) : (e = this._process(!0), i.unpad(e)), e;
          },
          blockSize: 128 / 32
        });
        var r = k.CipherParams = F.extend({
          /**
           * Initializes a newly created cipher params object.
           *
           * @param {Object} cipherParams An object with any of the possible cipher parameters.
           *
           * @example
           *
           *     var cipherParams = CryptoJS.lib.CipherParams.create({
           *         ciphertext: ciphertextWordArray,
           *         key: keyWordArray,
           *         iv: ivWordArray,
           *         salt: saltWordArray,
           *         algorithm: CryptoJS.algo.AES,
           *         mode: CryptoJS.mode.CBC,
           *         padding: CryptoJS.pad.PKCS7,
           *         blockSize: 4,
           *         formatter: CryptoJS.format.OpenSSL
           *     });
           */
          init: function(e) {
            this.mixIn(e);
          },
          /**
           * Converts this cipher params object to a string.
           *
           * @param {Format} formatter (Optional) The formatting strategy to use.
           *
           * @return {string} The stringified cipher params.
           *
           * @throws Error If neither the formatter nor the default formatter is set.
           *
           * @example
           *
           *     var string = cipherParams + '';
           *     var string = cipherParams.toString();
           *     var string = cipherParams.toString(CryptoJS.format.OpenSSL);
           */
          toString: function(e) {
            return (e || this.formatter).stringify(this);
          }
        }), a = C.format = {}, v = a.OpenSSL = {
          /**
           * Converts a cipher params object to an OpenSSL-compatible string.
           *
           * @param {CipherParams} cipherParams The cipher params object.
           *
           * @return {string} The OpenSSL-compatible string.
           *
           * @static
           *
           * @example
           *
           *     var openSSLString = CryptoJS.format.OpenSSL.stringify(cipherParams);
           */
          stringify: function(e) {
            var i, d = e.ciphertext, s = e.salt;
            return s ? i = A.create([1398893684, 1701076831]).concat(s).concat(d) : i = d, i.toString(m);
          },
          /**
           * Converts an OpenSSL-compatible string to a cipher params object.
           *
           * @param {string} openSSLStr The OpenSSL-compatible string.
           *
           * @return {CipherParams} The cipher params object.
           *
           * @static
           *
           * @example
           *
           *     var cipherParams = CryptoJS.format.OpenSSL.parse(openSSLString);
           */
          parse: function(e) {
            var i, d = m.parse(e), s = d.words;
            return s[0] == 1398893684 && s[1] == 1701076831 && (i = A.create(s.slice(2, 4)), s.splice(0, 4), d.sigBytes -= 16), r.create({ ciphertext: d, salt: i });
          }
        }, x = k.SerializableCipher = F.extend({
          /**
           * Configuration options.
           *
           * @property {Formatter} format The formatting strategy to convert cipher param objects to and from a string. Default: OpenSSL
           */
          cfg: F.extend({
            format: v
          }),
          /**
           * Encrypts a message.
           *
           * @param {Cipher} cipher The cipher algorithm to use.
           * @param {WordArray|string} message The message to encrypt.
           * @param {WordArray} key The key.
           * @param {Object} cfg (Optional) The configuration options to use for this operation.
           *
           * @return {CipherParams} A cipher params object.
           *
           * @static
           *
           * @example
           *
           *     var ciphertextParams = CryptoJS.lib.SerializableCipher.encrypt(CryptoJS.algo.AES, message, key);
           *     var ciphertextParams = CryptoJS.lib.SerializableCipher.encrypt(CryptoJS.algo.AES, message, key, { iv: iv });
           *     var ciphertextParams = CryptoJS.lib.SerializableCipher.encrypt(CryptoJS.algo.AES, message, key, { iv: iv, format: CryptoJS.format.OpenSSL });
           */
          encrypt: function(e, i, d, s) {
            s = this.cfg.extend(s);
            var z = e.createEncryptor(d, s), S = z.finalize(i), R = z.cfg;
            return r.create({
              ciphertext: S,
              key: d,
              iv: R.iv,
              algorithm: e,
              mode: R.mode,
              padding: R.padding,
              blockSize: e.blockSize,
              formatter: s.format
            });
          },
          /**
           * Decrypts serialized ciphertext.
           *
           * @param {Cipher} cipher The cipher algorithm to use.
           * @param {CipherParams|string} ciphertext The ciphertext to decrypt.
           * @param {WordArray} key The key.
           * @param {Object} cfg (Optional) The configuration options to use for this operation.
           *
           * @return {WordArray} The plaintext.
           *
           * @static
           *
           * @example
           *
           *     var plaintext = CryptoJS.lib.SerializableCipher.decrypt(CryptoJS.algo.AES, formattedCiphertext, key, { iv: iv, format: CryptoJS.format.OpenSSL });
           *     var plaintext = CryptoJS.lib.SerializableCipher.decrypt(CryptoJS.algo.AES, ciphertextParams, key, { iv: iv, format: CryptoJS.format.OpenSSL });
           */
          decrypt: function(e, i, d, s) {
            s = this.cfg.extend(s), i = this._parse(i, s.format);
            var z = e.createDecryptor(d, s).finalize(i.ciphertext);
            return z;
          },
          /**
           * Converts serialized ciphertext to CipherParams,
           * else assumed CipherParams already and returns ciphertext unchanged.
           *
           * @param {CipherParams|string} ciphertext The ciphertext.
           * @param {Formatter} format The formatting strategy to use to parse serialized ciphertext.
           *
           * @return {CipherParams} The unserialized ciphertext.
           *
           * @static
           *
           * @example
           *
           *     var ciphertextParams = CryptoJS.lib.SerializableCipher._parse(ciphertextStringOrParams, format);
           */
          _parse: function(e, i) {
            return typeof e == "string" ? i.parse(e, this) : e;
          }
        }), b = C.kdf = {}, W = b.OpenSSL = {
          /**
           * Derives a key and IV from a password.
           *
           * @param {string} password The password to derive from.
           * @param {number} keySize The size in words of the key to generate.
           * @param {number} ivSize The size in words of the IV to generate.
           * @param {WordArray|string} salt (Optional) A 64-bit salt to use. If omitted, a salt will be generated randomly.
           *
           * @return {CipherParams} A cipher params object with the key, IV, and salt.
           *
           * @static
           *
           * @example
           *
           *     var derivedParams = CryptoJS.kdf.OpenSSL.execute('Password', 256/32, 128/32);
           *     var derivedParams = CryptoJS.kdf.OpenSSL.execute('Password', 256/32, 128/32, 'saltsalt');
           */
          execute: function(e, i, d, s, z) {
            if (s || (s = A.random(64 / 8)), z)
              var S = h.create({ keySize: i + d, hasher: z }).compute(e, s);
            else
              var S = h.create({ keySize: i + d }).compute(e, s);
            var R = A.create(S.words.slice(i), d * 4);
            return S.sigBytes = i * 4, r.create({ key: S, iv: R, salt: s });
          }
        }, P = k.PasswordBasedCipher = x.extend({
          /**
           * Configuration options.
           *
           * @property {KDF} kdf The key derivation function to use to generate a key and IV from a password. Default: OpenSSL
           */
          cfg: x.cfg.extend({
            kdf: W
          }),
          /**
           * Encrypts a message using a password.
           *
           * @param {Cipher} cipher The cipher algorithm to use.
           * @param {WordArray|string} message The message to encrypt.
           * @param {string} password The password.
           * @param {Object} cfg (Optional) The configuration options to use for this operation.
           *
           * @return {CipherParams} A cipher params object.
           *
           * @static
           *
           * @example
           *
           *     var ciphertextParams = CryptoJS.lib.PasswordBasedCipher.encrypt(CryptoJS.algo.AES, message, 'password');
           *     var ciphertextParams = CryptoJS.lib.PasswordBasedCipher.encrypt(CryptoJS.algo.AES, message, 'password', { format: CryptoJS.format.OpenSSL });
           */
          encrypt: function(e, i, d, s) {
            s = this.cfg.extend(s);
            var z = s.kdf.execute(d, e.keySize, e.ivSize, s.salt, s.hasher);
            s.iv = z.iv;
            var S = x.encrypt.call(this, e, i, z.key, s);
            return S.mixIn(z), S;
          },
          /**
           * Decrypts serialized ciphertext using a password.
           *
           * @param {Cipher} cipher The cipher algorithm to use.
           * @param {CipherParams|string} ciphertext The ciphertext to decrypt.
           * @param {string} password The password.
           * @param {Object} cfg (Optional) The configuration options to use for this operation.
           *
           * @return {WordArray} The plaintext.
           *
           * @static
           *
           * @example
           *
           *     var plaintext = CryptoJS.lib.PasswordBasedCipher.decrypt(CryptoJS.algo.AES, formattedCiphertext, 'password', { format: CryptoJS.format.OpenSSL });
           *     var plaintext = CryptoJS.lib.PasswordBasedCipher.decrypt(CryptoJS.algo.AES, ciphertextParams, 'password', { format: CryptoJS.format.OpenSSL });
           */
          decrypt: function(e, i, d, s) {
            s = this.cfg.extend(s), i = this._parse(i, s.format);
            var z = s.kdf.execute(d, e.keySize, e.ivSize, i.salt, s.hasher);
            s.iv = z.iv;
            var S = x.decrypt.call(this, e, i, z.key, s);
            return S;
          }
        });
      })();
    });
  })(Q)), Q.exports;
}
var zr = I.exports, ir;
function Er() {
  return ir || (ir = 1, (function(E, q) {
    (function(w, y, C) {
      E.exports = y(T(), xr(), yr(), cr(), kr());
    })(zr, function(w) {
      return (function() {
        var y = w, C = y.lib, k = C.BlockCipher, F = y.algo, A = [], D = [], n = [], m = [], g = [], h = [], l = [], B = [], p = [], _ = [];
        (function() {
          for (var r = [], a = 0; a < 256; a++)
            a < 128 ? r[a] = a << 1 : r[a] = a << 1 ^ 283;
          for (var v = 0, x = 0, a = 0; a < 256; a++) {
            var b = x ^ x << 1 ^ x << 2 ^ x << 3 ^ x << 4;
            b = b >>> 8 ^ b & 255 ^ 99, A[v] = b, D[b] = v;
            var W = r[v], P = r[W], e = r[P], i = r[b] * 257 ^ b * 16843008;
            n[v] = i << 24 | i >>> 8, m[v] = i << 16 | i >>> 16, g[v] = i << 8 | i >>> 24, h[v] = i;
            var i = e * 16843009 ^ P * 65537 ^ W * 257 ^ v * 16843008;
            l[b] = i << 24 | i >>> 8, B[b] = i << 16 | i >>> 16, p[b] = i << 8 | i >>> 24, _[b] = i, v ? (v = W ^ r[r[r[e ^ W]]], x ^= r[r[x]]) : v = x = 1;
          }
        })();
        var H = [0, 1, 2, 4, 8, 16, 32, 64, 128, 27, 54], t = F.AES = k.extend({
          _doReset: function() {
            var r;
            if (!(this._nRounds && this._keyPriorReset === this._key)) {
              for (var a = this._keyPriorReset = this._key, v = a.words, x = a.sigBytes / 4, b = this._nRounds = x + 6, W = (b + 1) * 4, P = this._keySchedule = [], e = 0; e < W; e++)
                e < x ? P[e] = v[e] : (r = P[e - 1], e % x ? x > 6 && e % x == 4 && (r = A[r >>> 24] << 24 | A[r >>> 16 & 255] << 16 | A[r >>> 8 & 255] << 8 | A[r & 255]) : (r = r << 8 | r >>> 24, r = A[r >>> 24] << 24 | A[r >>> 16 & 255] << 16 | A[r >>> 8 & 255] << 8 | A[r & 255], r ^= H[e / x | 0] << 24), P[e] = P[e - x] ^ r);
              for (var i = this._invKeySchedule = [], d = 0; d < W; d++) {
                var e = W - d;
                if (d % 4)
                  var r = P[e];
                else
                  var r = P[e - 4];
                d < 4 || e <= 4 ? i[d] = r : i[d] = l[A[r >>> 24]] ^ B[A[r >>> 16 & 255]] ^ p[A[r >>> 8 & 255]] ^ _[A[r & 255]];
              }
            }
          },
          encryptBlock: function(r, a) {
            this._doCryptBlock(r, a, this._keySchedule, n, m, g, h, A);
          },
          decryptBlock: function(r, a) {
            var v = r[a + 1];
            r[a + 1] = r[a + 3], r[a + 3] = v, this._doCryptBlock(r, a, this._invKeySchedule, l, B, p, _, D);
            var v = r[a + 1];
            r[a + 1] = r[a + 3], r[a + 3] = v;
          },
          _doCryptBlock: function(r, a, v, x, b, W, P, e) {
            for (var i = this._nRounds, d = r[a] ^ v[0], s = r[a + 1] ^ v[1], z = r[a + 2] ^ v[2], S = r[a + 3] ^ v[3], R = 4, O = 1; O < i; O++) {
              var $ = x[d >>> 24] ^ b[s >>> 16 & 255] ^ W[z >>> 8 & 255] ^ P[S & 255] ^ v[R++], K = x[s >>> 24] ^ b[z >>> 16 & 255] ^ W[S >>> 8 & 255] ^ P[d & 255] ^ v[R++], L = x[z >>> 24] ^ b[S >>> 16 & 255] ^ W[d >>> 8 & 255] ^ P[s & 255] ^ v[R++], o = x[S >>> 24] ^ b[d >>> 16 & 255] ^ W[s >>> 8 & 255] ^ P[z & 255] ^ v[R++];
              d = $, s = K, z = L, S = o;
            }
            var $ = (e[d >>> 24] << 24 | e[s >>> 16 & 255] << 16 | e[z >>> 8 & 255] << 8 | e[S & 255]) ^ v[R++], K = (e[s >>> 24] << 24 | e[z >>> 16 & 255] << 16 | e[S >>> 8 & 255] << 8 | e[d & 255]) ^ v[R++], L = (e[z >>> 24] << 24 | e[S >>> 16 & 255] << 16 | e[d >>> 8 & 255] << 8 | e[s & 255]) ^ v[R++], o = (e[S >>> 24] << 24 | e[d >>> 16 & 255] << 16 | e[s >>> 8 & 255] << 8 | e[z & 255]) ^ v[R++];
            r[a] = $, r[a + 1] = K, r[a + 2] = L, r[a + 3] = o;
          },
          keySize: 256 / 32
        });
        y.AES = k._createHelper(t);
      })(), w.AES;
    });
  })(I)), I.exports;
}
var Sr = Er();
const Ar = /* @__PURE__ */ sr(Sr);
var Y = { exports: {} }, Dr = Y.exports, or;
function Hr() {
  return or || (or = 1, (function(E, q) {
    (function(w, y) {
      E.exports = y(T());
    })(Dr, function(w) {
      return w.enc.Utf8;
    });
  })(Y)), Y.exports;
}
var Pr = Hr();
const Wr = /* @__PURE__ */ sr(Pr), Rr = "a-very-secret-key-that-is-not-so-secret";
function Fr(E) {
  const q = JSON.parse(E.trim().startsWith("{") || E.trim().startsWith("[") ? E : Ar.decrypt(E.trim(), Rr).toString(Wr)), w = q?.tag_tags ?? q?.danbooru_tag ?? q;
  if (!Array.isArray(w)) throw new Error("智绘姬词库格式不正确");
  const y = [];
  for (const C of w) {
    const k = typeof C == "string" ? C : C?.text ?? C?.tag ?? C?.name, F = C?.desc ?? C?.translate ?? C?.translation ?? "";
    typeof k != "string" || !k.trim() || typeof F != "string" || y.push({
      name: k.trim(),
      translation: F.trim(),
      hot: q?.tag_tags ? -1 : typeof C?.hot == "number" ? C.hot : 0
    });
  }
  if (!y.length) throw new Error("智绘姬词库没有可读取的词条");
  return y;
}
async function qr(E, q) {
  const w = [
    `https://raw.githubusercontent.com/damoshen123/st-chatu8/${E}/tagData/${q}`,
    `https://cdn.jsdelivr.net/gh/damoshen123/st-chatu8@${E}/tagData/${q}`
  ];
  for (const y of w)
    try {
      const C = await fetch(y, { signal: AbortSignal.timeout(12e3), credentials: "omit", referrerPolicy: "no-referrer" });
      if (!C.ok) continue;
      return Fr(await C.text());
    } catch {
    }
  throw new Error(`无法加载智绘姬词库 ${q}`);
}
export {
  qr as fetchChatu8Pack,
  Fr as parseChatu8Pack
};
