const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');

const source = readFileSync(join(__dirname,'../static/js/footer-aurora.js'),'utf8');

// Exercise the real lazy loader on a device without WebGL. Creating a
// context already costs power, even if the first frame is never shown.
function fixture({reduced=false,contrast=false}={}) {
    const media = matches => {
        const query = new EventTarget();
        query.matches = matches;
        query.change = enabled => {
            query.matches = enabled;
            query.dispatchEvent(new Event('change'));
        };
        return query;
    };
    const calm = media(reduced);
    const forced = media(contrast);
    const strip = {};
    const footer = {querySelector: selector => selector==='.footer__rainbow' ? strip : null};
    let attempts = 0;
    let approach;
    class IntersectionObserver {
        constructor(handler) {
            approach=this;
            this.handler=handler;
        }
        disconnect() { this.target=null; }
        observe(target) { this.target=target; }
    }
    const document = {
        querySelector: selector => selector==='.footer' ? footer : null,
        createElement: name => {
            assert.equal(name,'canvas');
            return {setAttribute(){},getContext(){attempts++;return null;}};
        }
    };
    const window = {
        IntersectionObserver,
        matchMedia: query => query.includes('forced-colors') ? forced : calm
    };
    runInNewContext(source,{window,document,IntersectionObserver});
    return {
        calm,forced,strip,
        target:()=>approach?.target,
        approach:()=>approach?.handler([{isIntersecting:true}]),
        attempts:()=>attempts
    };
}

test('Changing motion before reaching the footer cancels even an already queued observation',()=>{
    const f=fixture();
    assert.equal(f.attempts(),0);
    f.calm.change(true);
    f.approach();
    assert.equal(f.attempts(),0);
    f.calm.change(false);
    assert.equal(f.target(),f.strip);
    f.approach();
    assert.equal(f.attempts(),1);
    assert.equal(f.target(),null);
});

test('System colors and reduced motion must both allow a new canvas',()=>{
    const f=fixture({reduced:true,contrast:true});
    f.calm.change(false);
    f.approach();
    assert.equal(f.attempts(),0);
    f.forced.change(false);
    assert.equal(f.target(),f.strip);
    f.forced.change(true);
    f.approach();
    assert.equal(f.attempts(),0);
    f.forced.change(false);
    f.approach();
    assert.equal(f.attempts(),1);
});
