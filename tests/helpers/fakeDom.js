/**
 * @file Minimal in-memory DOM used by the tests, so the suite needs no jsdom
 * or other third-party package. Setting innerHTML throws on purpose: any code
 * path that uses it fails the test, which proves the XSS-safe rendering rule.
 */

/** A tiny DOM element with attributes, children, and event listeners. */
export class FakeElement {
  /**
   * @param {string} tagName
   * @param {FakeDocument} doc
   */
  constructor(tagName, doc) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this._attrs = new Map();
    this._text = '';
    this._listeners = new Map();
  }

  set innerHTML(_value) {
    throw new Error('innerHTML is forbidden (XSS risk) - use textContent');
  }

  get innerHTML() {
    throw new Error('innerHTML is forbidden (XSS risk) - use textContent');
  }

  set textContent(value) {
    this._text = String(value);
    this.children = [];
  }

  get textContent() {
    return this._text + this.children.map((c) => c.textContent).join('');
  }

  setAttribute(name, value) {
    this._attrs.set(name, String(value));
  }

  getAttribute(name) {
    return this._attrs.has(name) ? this._attrs.get(name) : null;
  }

  removeAttribute(name) {
    this._attrs.delete(name);
  }

  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }

  removeChild(child) {
    const index = this.children.indexOf(child);
    if (index !== -1) this.children.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }

  addEventListener(type, fn, options = {}) {
    const once = typeof options === 'object' && options !== null && options.once === true;
    const list = this._listeners.get(type) ?? [];
    if (!list.some((l) => l.fn === fn)) list.push({ fn, once });
    this._listeners.set(type, list);
  }

  removeEventListener(type, fn) {
    const list = this._listeners.get(type) ?? [];
    this._listeners.set(type, list.filter((l) => l.fn !== fn));
  }

  dispatchEvent(event) {
    event.target ??= this;
    event.currentTarget = this;
    for (const listener of [...(this._listeners.get(event.type) ?? [])]) {
      if (listener.once) this.removeEventListener(event.type, listener.fn);
      listener.fn.call(this, event);
    }
    return true;
  }

  /** @returns {number} Number of listeners attached for an event type. */
  listenerCount(type) {
    return (this._listeners.get(type) ?? []).length;
  }

  /**
   * Find all descendants with a given tag name.
   * @param {string} tagName
   * @returns {FakeElement[]}
   */
  findAll(tagName) {
    const wanted = tagName.toUpperCase();
    const found = [];
    for (const child of this.children) {
      if (child.tagName === wanted) found.push(child);
      found.push(...child.findAll(tagName));
    }
    return found;
  }
}

/** A tiny document that counts how many elements were created. */
export class FakeDocument {
  constructor() {
    this.createdCount = 0;
    this.body = new FakeElement('body', this);
  }

  createElement(tagName) {
    this.createdCount += 1;
    return new FakeElement(tagName, this);
  }
}
