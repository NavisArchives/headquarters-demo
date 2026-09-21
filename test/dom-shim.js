// A DOM small enough to read in one sitting, for testing the screens under
// vitest's `environment: 'node'`. No dependency is added for this: the screen
// code uses a dozen DOM calls, all of them listed here, and a shim keeps the
// "zero dependencies" rule while still putting the rendered markup under test.
//
// It is deliberately not a browser. It records structure and attributes, and
// serialises them back to HTML so a test can assert on what a browser would
// actually receive.

const VOID_TAGS = new Set(['link', 'meta', 'br', 'hr', 'img', 'input']);
// Attributes the screens set as properties rather than through setAttribute.
const PROPERTY_ATTRS = ['id', 'href', 'target', 'rel', 'type', 'src', 'alt', 'dateTime', 'tabIndex'];
const ATTR_NAME = { dateTime: 'datetime', tabIndex: 'tabindex' };

const escape = (value) => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

class TextNode {
  constructor(text) { this.nodeValue = String(text); }
  get textContent() { return this.nodeValue; }
}

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.style = { cssText: '' };
    this._text = '';
  }

  set className(value) { this.attributes.class = value; }
  get className() { return this.attributes.class ?? ''; }

  set textContent(value) { this._text = String(value); this.children = []; }
  get textContent() {
    return this._text + this.children.map((child) => child.textContent).join('');
  }

  get childElementCount() { return this.children.filter((c) => c instanceof Element).length; }

  /** `node.firstChild` — what `clear()` in dom.js walks. */
  get firstChild() { return this.children[0] ?? null; }

  appendChild(child) { this.children.push(child); child.parentNode = this; return child; }

  removeChild(child) {
    const at = this.children.indexOf(child);
    if (at !== -1) this.children.splice(at, 1);
    child.parentNode = null;
    return child;
  }

  /** `node.remove()` — a real DOM method the screens use to take an element
   *  back off the page (the invoice's font stylesheet). */
  remove() { this.parentNode?.removeChild(this); }
  append(...nodes) { for (const node of nodes) if (node) this.appendChild(node); return this; }

  /** `node.replaceChildren(...)` — how the screens repaint a host in place. */
  replaceChildren(...nodes) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = '';
    for (const node of nodes) if (node) this.appendChild(node);
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }

  /** Fire a listener the way a click would, for the tests that need one. */
  dispatch(type, event = {}) {
    for (const fn of this.listeners[type] ?? []) fn(event);
  }

  /** Every element in this subtree, this one first. */
  all() {
    const out = [this];
    for (const child of this.children) if (child instanceof Element) out.push(...child.all());
    return out;
  }

  find(tagName) { return this.all().filter((node) => node.tagName === tagName); }

  get outerHTML() {
    const attrs = { ...this.attributes };
    for (const prop of PROPERTY_ATTRS) {
      if (this[prop] !== undefined) attrs[ATTR_NAME[prop] ?? prop] = this[prop];
    }
    const pairs = Object.entries(attrs)
      .map(([name, value]) => ` ${name}="${escape(value)}"`).join('');
    if (VOID_TAGS.has(this.tagName) && !this.children.length && !this._text) {
      return `<${this.tagName}${pairs}>`;
    }
    return `<${this.tagName}${pairs}>${this.innerHTML}</${this.tagName}>`;
  }

  get innerHTML() {
    return escape(this._text) + this.children
      .map((child) => (child instanceof Element ? child.outerHTML : escape(child.nodeValue)))
      .join('');
  }
}

class Fragment extends Element {
  constructor() { super(null); }
  get outerHTML() { return this.innerHTML; }
}

/** Install a fresh `document` (and `navigator`) on globalThis; returns it. */
export function installDom() {
  const head = new Element('head');
  const document = {
    head,
    createElement: (tagName) => new Element(tagName),
    createTextNode: (text) => new TextNode(text),
    createDocumentFragment: () => new Fragment(),
    getElementById: (id) => head.all().find((node) => node.id === id) ?? null,
  };
  globalThis.document = document;
  globalThis.navigator ??= {};
  return document;
}

/** Serialise anything this shim produced. */
export const html = (node) => (node instanceof Element ? node.outerHTML : String(node ?? ''));

export { Element, Fragment, TextNode };
