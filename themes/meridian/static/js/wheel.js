// Five views of the same mechanism. Astronomy uses elapsed time before
// J2000. The last view intentionally switches to editorial age IDs.
window.mountWheel = function (root, catalogue, ages, initialAge, motion, palette) {
    'use strict';
    const wheel = root.querySelector('.wheel');
    const mode = root.dataset.wheelEmbed;
    const labels = JSON.parse(root.dataset.instrument);
    const lang = document.documentElement.lang;
    const rtl = document.dir === 'rtl';
    const arrow = rtl ? ' ←' : ' →';
    const byYear = new Intl.NumberFormat(lang, {style:'unit',unit:'year',unitDisplay:'short'});
    const byHour = new Intl.NumberFormat(lang, {style:'unit',unit:'hour',unitDisplay:'narrow'});
    const byMinute = new Intl.NumberFormat(lang, {style:'unit',unit:'minute',unitDisplay:'narrow',minimumIntegerDigits:2});
    const controls = wheel.querySelector('.wheel__player').dataset;
    const playLabels = {play:controls.runPlay, pause:controls.runPause, replay:labels.replay};
    // Keep the diagram’s compact English unit. Localized labels and the
    // accessible time readout follow the reader's own number conventions.
    const cycle = years => lang === 'en' ? years.toLocaleString('en')+' YR'
        : byYear.format(years).toLocaleUpperCase(lang);
    const periodLabel = cycle(25772);
    const ageLabel = cycle(2160);
    const tiltLabel = (23.4).toLocaleString(lang)+'°';
    const names = ['rotation', 'precession', 'sky', 'horizon', 'ages'];
    const entry = names.indexOf(mode || new URLSearchParams(location.search).get('view'));
    const needsGlobe = !mode || mode === 'precession';
    const find = selector => wheel.querySelector(selector);
    const canvas = find('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx || !window.ResizeObserver || !window.IntersectionObserver) return;
    const articles = [...wheel.querySelectorAll('article')];
    const nav = find('.wheel__nav');
    const views = [...wheel.querySelectorAll('[name="wheel-view"]')];
    const reset = find('[data-reset]');
    const labelFont = getComputedStyle(wheel).getPropertyValue('--font-family-tech').trim() || 'monospace';
    const prev = find('[data-prev]'), next = find('[data-next]');
    const run = find('[data-run]'), runLabel = find('[data-run-label]'), range = find('[type=range]');
    const lines = find('[type=checkbox]'), ring = find('.wheel__ring');
    const signs = [...ring.querySelectorAll('button')];
    const chapter = find('[data-chapter]');
    const output = find('[data-output]');
    let gold, ice, pale;
    const tau = Math.PI * 2, rad = tau / 360;
    const tilt = 23.44 * rad, sin = Math.sin, cos = Math.cos;
    const period = 25772;
    let step = 0, hours = 0, years = 0, age = initialAge || 12;
    let sky, land, size, edge, playing = false, raf, last;

    const clamp = v => Math.max(0, Math.min(1, v));

    // Work in a square of 1000 drawing units, centred in the viewport.
    function path(points, color, weight = 1.5, dash = []) {
        ctx.beginPath();
        for (const [x, y] of points) ctx.lineTo(x, y);
        ctx.strokeStyle = color;
        ctx.lineWidth = weight;
        ctx.setLineDash(dash);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    function dot(x, y, r, fill) {
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, tau);
        ctx.fill();
    }
    function glow(x, y, r, color, opacity) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, color + opacity);
        g.addColorStop(1, color + '00');
        dot(x, y, r, g);
    }
    function label(text, x, y, color = pale) {
        ctx.font = '500 ' + Math.max(21, 11000 / size) + 'px ' + labelFont;
        ctx.textAlign = 'center';
        ctx.fillStyle = color;
        ctx.fillText(text, x, y, Math.max(120, 2*(edge-Math.abs(x)-36)));
    }
    function curve(fn, color, weight, dash) {
        path(Array.from({length: 181}, (_, i) => fn(i * tau / 180)), color, weight, dash);
    }

    // Decorative flecks remain on the editorial wheel and as an offline fallback.
    let seed = 73;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const dust = Array.from({length: 1150}, () =>
        [(random() - .5) * 2, (random() - .5) * 2, random()]);
    const surface = document.createElement('canvas');
    const paint = surface.getContext('2d');
    let texture;
    // Only the first two views need the globe. Keep the seeded pattern
    // stable across views, and interpolate each cell a row at a time.
    function prepareTexture() {
        texture = new Uint8Array(1024 * 512);
        for (let scale = 64; scale >= 4; scale /= 2) {
            const n = 1024 / scale;
            const weight = Math.sqrt(scale) * 10;
            const field = Float32Array.from({length: n * (n / 2 + 1)}, random);
            for (let y = 0, k = 0; y < 512; y++) {
                const row = Math.floor(y / scale) * n;
                const f = (y / scale) % 1;
                for (let cell = 0; cell < n; cell++) {
                    const a = row + cell, b = row + (cell + 1) % n;
                    for (let x = 0; x < scale; x++) {
                        const t = x / scale;
                        texture[k++] += weight * (
                            (field[a] * (1-t) + field[b] * t) * (1-f) +
                            (field[a+n] * (1-t) + field[b+n] * t) * f);
                    }
                }
            }
        }
    }

    // J2000 unit directions, with +x right, +y up and +z towards the
    // observer. A star at longitude zero is directly behind Earth at reset.
    function direction(lon, lat) {
        return [-sin(lon)*cos(lat), sin(lat), -cos(lon)*cos(lat)];
    }
    // If the catalogue cannot load, the fallback follows the same projection.
    let stars = dust.map(([u,v,b]) => {
        const [x,y,z] = direction(Math.PI*u, Math.asin(v));
        return {x,y,z, radius: 1+2*b**4, brightness: .35+.5*b, tint: 'cool'};
    });
    function prepareStars(data) {
        stars = data.stars.concat(data.off_band || []).map(([lon, lat, mag, bv]) => {
            const [x,y,z] = direction(lon*rad, lat*rad);
            return {x,y,z, radius: Math.max(.85, 3.7 - .46*mag),
                brightness: clamp(1.2 - .14*mag), tint: bv < .1 ? 'cool' : bv < .7 ? 'star' : 'warm'};
        });
    }

    // A small tracking arc around the spin axis follows a rotating meridian.
    // As the cone comes into view, lift the camera and follow the pole instead.
    // Both paths close after one cycle. No wall-clock drift or star parallax.
    function camera(spin, phase) {
        const track = (1-zoom)*.21*sin(spin);
        const yaw = zoom*.19*sin(phase);
        const elevation = (1-zoom)*.045*(1-cos(spin)) + zoom*(.39 + .09*(1-cos(phase)));
        const c = cos(tilt), s = sin(tilt);
        const ct = cos(track), st = sin(track), cy = cos(yaw), sy = sin(yaw);
        const ce = cos(elevation), se = sin(elevation);
        function project(x,y,z) {
            const equator = c*x + s*y, north = -s*x + c*y;
            const side = ct*equator - st*z, front = st*equator + ct*z;
            const right = c*side - s*north, up = s*side + c*north;
            const depth = sy*right + cy*front;
            return [cy*right - sy*front, ce*up - se*depth, se*up + ce*depth];
        }
        return project;
    }

    function backdrop(project, halfHeight) {
        // Rectilinear projection of a celestial sphere. Transform the basis
        // once per frame so the star loop needs neither trig nor allocations.
        const [xx,xy,xz] = project(1,0,0);
        const [yx,yy,yz] = project(0,1,0);
        const [zx,zy,zz] = project(0,0,1);
        const focal = Math.max(760, edge*.54);
        const pixel = 1000/size;
        ctx.save();
        for (const star of stars) {
            const {x,y,z} = star;
            const depth = -(x*xz + y*yz + z*zz);
            if (depth <= 0) continue;
            const sx = focal*(x*xx + y*yx + z*zx)/depth;
            const sy = 55*zoom - focal*(x*xy + y*yy + z*zy)/depth;
            if (Math.abs(sx) > edge+14 || Math.abs(sy) > halfHeight+14) continue;
            const tint = palette[star.tint];
            ctx.globalAlpha = star.brightness;
            if (star.radius > 2.6) glow(sx,sy,14,tint,'55');
            dot(sx,sy,Math.max(.58*pixel, star.radius),tint);
        }
        ctx.restore();
    }

    // Orthographic ray/sphere intersection. Invert the projected pole
    // orientation for each sample, then turn longitude beneath the light.
    let img, lastGlobe = [];
    function rasterizeGlobe(dim, pole, spin, sun) {
        if (!texture) prepareTexture();
        const [lx,ly,lz] = sun;
        const half = Math.hypot(lx, ly, lz+1);
        const [px, py, pz] = pole;
        const h = Math.hypot(px, py);
        if (!img || surface.width !== dim) {
            surface.width = surface.height = dim;
            img = paint.createImageData(dim, dim);
        }
        const pixels = img.data;
        // Tie the unlit limb to Bifrost charcoal. Lift the shadows on paper.
        const shadow = palette.light ? 1 : 0;
        for (let j = 0; j < dim; j++) {
            const y = 1 - (j + .5) * 2 / dim;
            for (let i = 0; i < dim; i++) {
                const x = (i + .5) * 2 / dim - 1;
                const d = 1 - x*x - y*y;
                if (d <= 0) continue;
                const z = Math.sqrt(d);
                const lat = Math.asin(px*x + py*y + pz*z);
                const lon = Math.atan2((py*x - px*y)/h, z*h - (px*x + py*y)*pz/h) - spin;
                const u = Math.floor(1024 * ((lon / tau + 2.56) % 1));
                const v = Math.min(511, Math.floor(256 - lat * 512 / Math.PI));
                const k = v * 1024 + u;
                const continent = land && (land[k >> 3] >> (k & 7)) & 1;
                const relief = texture[k] / 160;
                const cloud = clamp((texture[(v*1024 + ((u + Math.round(22*sin(lat*12))) & 1023))] - 116)/40);
                const light = clamp(lx*x + ly*y + lz*z + .08);
                const air = Math.pow(1-z, 3) * (.3 + 1.6 * light);
                const haze = cloud*130 + clamp((Math.abs(lat)-1.27)*6)*150;
                const spec = continent ? 0 : 72 * Math.pow(clamp((lx*x + ly*y + (lz+1)*z)/half), 48);
                const o = (j*dim + i)*4;
                pixels[o] = 18 + 9*shadow + light * ((continent ? 92*relief : 7) + haze + spec) + 114*air;
                pixels[o+1] = 23 + 8*shadow + light * ((continent ? 118*relief+43 : 62*relief+33) + haze + spec) + 166*air;
                pixels[o+2] = 29 + 5*shadow + light * ((continent ? 101*relief+29 : 96*relief+53) + haze + spec) + 188*air;
                pixels[o+3] = 255;
            }
        }
        paint.putImageData(img, 0, 0);
    }

    function globe(r, pole, spin, sun) {
        // Catalogue, viewport and visibility notifications can all redraw
        // the same still frame. Only shade the sphere when it changes.
        const dim = Math.min(540, Math.ceil(r * size / 350));
        const state = [dim, ...pole, spin, ...sun, land, palette.light];
        if (state.some((value,i) => value !== lastGlobe[i])) {
            rasterizeGlobe(dim, pole, spin, sun);
            lastGlobe = state;
        }
        glow(0, 0, r*1.38, ice, palette.light ? '44' : '77');
        ctx.drawImage(surface, -r, -r, 2*r, 2*r);
        curve(a => [r*cos(a), r*sin(a)], ice+'88', 2);
    }

    function earth(halfHeight) {
        const cone = step === 1, r = 294 - 111*zoom;
        const spin = tau*hours/24, phase = tau*years/period;
        const project = camera(spin, phase);
        backdrop(project, halfHeight);
        const angle = Math.PI/2 + phase*zoom;
        const pole = a => project(...direction(a, Math.PI/2-tilt));
        const p = pole(angle);
        const tip = a => [pole(a)[0]*426, -pole(a)[1]*426];
        const [x, y] = tip(angle);
        ctx.translate(0, 55*zoom);
        if (zoom > 0) {
            ctx.globalAlpha = zoom;
            for (let i = 0; i < 96; i++) path([[0,0], tip(tau*i/96)], gold+'24', 1);
            curve(tip, gold, 2.5);
            label(periodLabel, 0, -448, gold);
            ctx.globalAlpha = 1;
        }
        const [nx,ny] = project(0,1,0);
        path([[450*nx,-450*ny],[-405*nx,405*ny]], ice, 2, [5,8]);
        path([[x,y],[-x,-y]], gold, 4);
        // Measure the zero meridian in the same camera basis as the stars.
        // Its projection into the equator is implicit in this atan2.
        const [mx,my,mz] = project(0,0,1);
        const offset = Math.atan2(p[1]*mx - p[0]*my, mz - p[2]*(mx*p[0]+my*p[1]+mz*p[2]));
        globe(r, p, spin + offset, project(-.73,.54,.42));
        // Only the near half of the equator is visible.
        const h = Math.hypot(p[0], p[1]);
        const eq = a => [r * (p[1]*cos(a) - p[0]*p[2]*sin(a))/h,
            r * (p[0]*cos(a) + p[1]*p[2]*sin(a))/h];
        path(Array.from({length: 101}, (_,i) => eq(i*Math.PI/100)), '#bbebffbb', 2);
        path([[x,y],[-x,-y]], gold+'80', 2, [5,9]);
        dot(x,y,8,gold);
        glow(x,y,35,gold,palette.light ? '42' : 'aa');
        if (!cone && zoom === 0) {
            path(Array.from({length: 26}, (_,i) => {
                const [ax,ay] = project(-sin(tilt*i/25),cos(tilt*i/25),0);
                return [346*ax,-346*ay];
            }),gold,2);
            label(tiltLabel,-79,-364,gold);
            label('N', x-22, y-10, gold);
            label('S', -x+22, -y+20, gold);
            path([[-350,0],[-310,0]], ice);
            path([[310,0],[350,0]], ice);
        }
    }

    // J2000 ecliptic coordinates. Looking back increases the longitude of
    // the equinox. Eastward longitudes run left on the sky seen from Earth.
    function skyView() {
        const horizon = step === 3;
        const lon = tau*years/period;
        const project = (l,b) => {
            if (!horizon) {
                const r = 316 - b*305;
                return [r*cos(l), -r*sin(l)];
            }
            const delta = Math.atan2(sin(l-lon), cos(l-lon));
            return [-700*(delta*sin(tilt)+b*cos(tilt)), 176+700*(delta*cos(tilt)-b*sin(tilt))];
        };
        if (horizon) {
            glow(0,220,edge+450,'#a3c4f3',palette.light ? '52' : '46');
            glow(0,205,650,'#f7a99c','bd');
        } else {
            // Polar chart of a band around the ecliptic. The equator has
            // latitude atan(-tan(obliquity) sin(longitude - equinox)).
            for (let i=0; i<120; i++) {
                const a = tau*i/120;
                path([project(a,0),project(a,i%10 ? -.018 : -.05)], gold+'88');
            }
            curve(a => project(a,0), gold, 2);
            curve(a => project(a,-Math.atan(Math.tan(tilt)*sin(a-lon))),ice,2.5);
        }
        if (lines.checked) for (const group of sky.zodiac) {
            for (const segment of group.lines) {
                const pts = segment.map(([l,b]) => project(l*rad,b*rad));
                for (let i=1; i<pts.length; i++) {
                    if (Math.abs(pts[i][1]-pts[i-1][1]) < 900) path([pts[i-1], pts[i]],ice+'a6',1.6);
                }
            }
            if (!horizon) label(group.id.toUpperCase(), ...project(group.center*rad,-.41));
        }
        for (const [l,b,m] of sky.stars) {
            const [x,y] = project(l*rad,b*rad);
            if (Math.abs(x)>edge+8 || Math.abs(y)>505) continue;
            dot(x,y,Math.max(.85, 5.1-m*.72),m<3 ? pale : palette.cool+'9c');
            if (m<2) glow(x,y,15,ice,'a0');
        }
        const [x,y] = project(lon,0);
        if (horizon) {
            // Name the nearest plotted figure, without implying an IAU boundary.
            const separation = group => Math.abs(Math.atan2(sin(group.center*rad-lon),cos(group.center*rad-lon)));
            const nearest = sky.zodiac.reduce((a,b) => separation(a) < separation(b) ? a : b);
            path([[-edge,y],[edge,y]],gold+'66',1,[5,8]);
            glow(x,y,180,'#fbcab5','ed');
            glow(x,y,85,'#fbf8cc','ff');
            // Fill the actual window, letting the distant peaks level off at the edges.
            const ridges = palette.light ? ['#cfbaf0','#a3c4f3','#26488c'] : ['#665679','#394b65','#212529'];
            ridges.forEach((color,i) => {
                ctx.beginPath();
                for (let k=-edge; k<=edge+3; k+=3) {
                    const ridge = Math.min(940, Math.abs(k)) * .23 * (1 + .19*sin(k*.02+i) + .09*sin(k*.05) + .05*cos(k*.17+i));
                    ctx.lineTo(k, y+15+50*i-ridge);
                }
                ctx.lineTo(edge,650);
                ctx.lineTo(-edge,650);
                ctx.fillStyle = color;
                ctx.fill();
            });
            label('E',0,330,'#f8f9fa');
            // Let the landscape settle into the page at both ends, like the
            // other scenes, instead of stopping at a straight edge.
            const end = canvas.height*500/Math.min(canvas.width,canvas.height);
            ctx.globalCompositeOperation = 'destination-out';
            for (const from of [-end, end]) {
                const to = from*.68;
                const fade = ctx.createLinearGradient(0,from,0,to);
                fade.addColorStop(0,'#000');
                fade.addColorStop(1,'#0000');
                ctx.fillStyle = fade;
                ctx.fillRect(-edge-1,Math.min(from,to),2*edge+2,Math.abs(from-to));
            }
            ctx.globalCompositeOperation = 'source-over';
            if (lines.checked) label((labels.near + '  ·  ' + (labels.signs[nearest.id] || nearest.name)).toLocaleUpperCase(lang), 0, -414);
        } else {
            label(labels.march.toLocaleUpperCase(lang), 0, -5, gold);
            label(labels.equinox.toLocaleUpperCase(lang), 0, 35, gold);
            path([[x*.31,y*.31],[x,y]],gold+'ac',1.7,[6,9]);
        }
        glow(x,y,48,gold,palette.light ? '55' : 'ff');
        if (palette.light) dot(x,y,horizon?29:14,gold);
        dot(x,y,horizon?26:10,'#fbf8cc');
    }

    function draw() {
        if (!size) return;
        gold = palette.axis;
        ice = palette.grid;
        pale = palette.star;
        ctx.setTransform(1,0,0,1,0,0);
        ctx.clearRect(0,0,canvas.width,canvas.height);
        const scale = Math.min(canvas.width,canvas.height)/1000;
        ctx.setTransform(scale,0,0,scale,canvas.width/2,canvas.height/2);
        if (step === 2 || step === 3) {
            if (sky) skyView();
            else label(labels.unavailable,0,0);
            return;
        }
        const halfHeight = canvas.height/(2*scale);
        if (step < 2) earth(halfHeight);
        else {
            for (const [u,v,b] of dust) {
                const x = u*edge, y = v*halfHeight;
                dot(x,y, .55+2.1*b**6, b>.92 ? pale+'b0' : palette.cool+'55');
                if (b>.985) glow(x,y,15,ice,'66');
            }
            for (const r of [312, 410, 483]) curve(a => [r*sin(a),-r*cos(a)], ice+'88', 1.5);
            for (let i=0; i<144; i++) {
                const a = tau*(i+6)/144;
                path([[483*sin(a),-483*cos(a)],[(i%12?470:312)*sin(a),-(i%12?470:312)*cos(a)]], ice+'88');
            }
            const a = tau*age/12;
            glow(410*sin(a),-410*cos(a),150,gold,'98');
            label('30°',0,-155,gold);
            label(ageLabel,0,180);
        }
    }

    function resize() {
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        const ratio = Math.min(2, window.devicePixelRatio || 1);
        const w = Math.round(width*ratio), h = Math.round(height*ratio);
        if (size === Math.min(width,height) && canvas.width === w && canvas.height === h) return;
        size = Math.min(width,height);
        canvas.width = w;
        canvas.height = h;
        edge = size ? 500*width/size : 0;
        draw();
    }
    function update() {
        let text;
        if (step === 4) {
            signs.forEach((btn,i) => btn.setAttribute('aria-pressed', i+1 === age));
            chapter.textContent = ages[age].name + arrow;
            wheel.dataset.selectedAge = age;
            chapter.href = ages[age].href;
            if (mode) guideLink();
            text = ages[age].name;
            range.value = age;
        } else if (step === 0) {
            range.value = hours * 60;
            text = byHour.format(Math.floor(range.value/60)) + ' ' + byMinute.format(range.value%60);
        } else {
            range.value = years;
            text = byYear.format(Math.round(years));
        }
        range.setAttribute('aria-valuetext', step > 0 && step < 4 ? labels.before + ' · ' + text : text);
        output.textContent = text;
        const span = range.max - range.min;
        range.style.setProperty('--fill', (span ? 100*(range.value-range.min)/span : 0) + '%');
        draw();
    }
    function setRun(state) {
        run.setAttribute('data-play-state', state);
        runLabel.textContent = playLabels[state];
    }
    function stop() {
        playing = false;
        cancelAnimationFrame(raf);
        setRun(Number(range.value) === Number(range.max) ? 'replay' : 'play');
    }
    function seek(value) {
        settle();
        if (step === 0) hours = value/60;
        else if (step === 4) {
            age = Math.round(value);
            if (!mode) ages[age].el.click();
        } else years = value;
        update();
    }
    function play(now) {
        if (!playing) return;
        const max = Number(range.max);
        const value = step === 0 ? hours*60 : years;
        const delta = (now-last) * max / (step === 0 ? 15000 : 30000);
        last = now;
        seek(Math.min(max, value+delta));
        if (value+delta >= max) stop();
        else raf = requestAnimationFrame(play);
    }
    const guide = mode && find('[data-open-guide]');
    const guidePath = guide && guide.href;
    const titles = mode ? [] : views.map(radio => radio.parentElement.querySelector('.wheel__long').textContent);
    let zoom = 0, transition;
    function settle() {
        cancelAnimationFrame(transition);
        zoom = step === 0 ? 0 : 1;
    }
    function guideLink() {
        guide.href = guidePath+'?view='+names[step]+(step === 4 ? '&age='+age : '')+'#guide';
    }
    function view(index, initial = false) {
        const move = !initial && step < 2 && index < 2 && step !== index && !motion.matches;
        const from = zoom;
        step = index;
        wheel.dataset.view = names[step];
        settle();
        if (move) {
            const start = performance.now();
            const to = zoom;
            zoom = from;
            transition = requestAnimationFrame(function frame(now) {
                const t = clamp((now-start)/950);
                zoom = from + (to-from) * t*t*(3-2*t);
                draw();
                if (t < 1) transition = requestAnimationFrame(frame);
            });
        }
        if (mode) {
            if (step !== 4) guideLink();
            if (mode === 'precession') {
                const copy = find('[data-motion-description]');
                copy.textContent = step === 0 ? copy.dataset.rotation : copy.dataset.precession;
            }
        } else {
            articles.forEach((article,i) => article.hidden = i !== step);
            prev.disabled = !step;
            find('[data-explore]').hidden = step === 4;
            next.textContent = step === 4 ? controls.exploreLabel+' ↓' : titles[step+1] + arrow;
        }
        if (views[step]) views[step].checked = true;
        reset.hidden = step === 4;
        find('.wheel__lines').hidden = step !== 2 && step !== 3;
        find('.wheel__scale').textContent = step === 0 ? labels.elapsed :
            step === 4 ? labels.age : labels.before;
        run.hidden = step === 4 || motion.matches;
        ring.hidden = step !== 4;
        range.min = step === 4 ? 1 : 0;
        range.max = step === 4 ? 12 : step === 0 ? 1440 : period;
        update();
        stop();
    }
    function navigate(index) {
        view(index);
        // On short screens reveal the new drawing, leaving the navbar clear.
        const switcher = find('.wheel__views');
        const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
        if (switcher.getBoundingClientRect().top < inset) {
            switcher.scrollIntoView({behavior: motion.matches ? 'instant' : 'smooth'});
        }
    }
    views.forEach((radio, index) => radio.onchange = () => {
        if (radio.checked) navigate(index);
    });
    reset.onclick = () => { seek(0); stop(); };
    if (next) next.onclick = () => {
        if (step < 4) navigate(step+1);
        else {
            ages[age].el.click();
            location.hash = 'observatory';
        }
    };
    if (prev) prev.onclick = () => {
        navigate(step-1);
        if (prev.disabled) views[0].focus({preventScroll:true});
    };
    range.oninput = () => { seek(Number(range.value)); stop(); };
    lines.onchange = draw;
    run.onclick = () => {
        if (playing) return stop();
        if (Number(range.value) === Number(range.max)) seek(0);
        last = performance.now();
        playing = true;
        setRun('pause');
        raf = requestAnimationFrame(play);
    };
    signs.forEach((btn,i) => {
        const a = tau*(i+1)/12;
        btn.style.setProperty("--dx", sin(a));
        btn.style.setProperty("--dy", cos(a));
        btn.onclick = () => seek(i+1);
    });
    root.addEventListener('agechange', e => {
        if (e.detail && e.detail !== age) {
            age = e.detail;
            if (step === 4) update();
        }
    });
    let drag;
    canvas.onpointerdown = e => {
        if (e.button !== 0 || !e.isPrimary) return;
        canvas.setPointerCapture(e.pointerId);
        drag = {x:e.clientX, y:e.clientY, start:Number(range.value), bounds:canvas.getBoundingClientRect()};
    };
    canvas.onpointermove = e => {
        if (!drag || !canvas.hasPointerCapture(e.pointerId)) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved) {
            if (Math.hypot(dx, dy) < 5) return;
            if (step !== 4 && Math.abs(dy) > Math.abs(dx)) {
                drag = null;
                return;
            }
            drag.moved = true;
            stop();
        }
        if (step === 4) {
            const x = e.clientX - drag.bounds.left - drag.bounds.width/2;
            const y = e.clientY - drag.bounds.top - drag.bounds.height/2;
            const sector = Math.round(Math.atan2(x,-y)*12/tau);
            const candidate = sector > 0 ? sector : sector + 12;
            if (Math.hypot(x,y) > size*.2 && age !== candidate) seek(candidate);
        } else {
            seek(Number(range.max)*clamp(drag.start/Number(range.max) + (e.clientX-drag.x)/size));
        }
        stop();
    };
    canvas.onpointerup = e => {
        if (drag && !drag.moved && canvas.hasPointerCapture(e.pointerId) && !run.hidden) run.click();
        drag = null;
    };
    canvas.onlostpointercapture = () => drag = null;
    motion.addEventListener('change', () => {
        stop();
        settle();
        run.hidden = step === 4 || motion.matches;
        draw();
    });
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
    new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) { stop(); settle(); }
        else draw();
    }).observe(canvas);
    catalogue.then(data => {
        sky = data;
        if (data && needsGlobe) prepareStars(data);
        draw();
    });
    if (needsGlobe) fetch(canvas.dataset.mask).then(r => {
        if (!r.ok) throw Error();
        return r.arrayBuffer();
    }).then(buffer => {
        land = new Uint8Array(buffer);
        draw();
    }).catch(() => { /* Retain the axis and shaded sphere offline. */ });
    wheel.hidden = find('.wheel__player').hidden = false;
    if (!mode) nav.hidden = find('.wheel__views').hidden = false;
    wheel.dataset.ready = '';
    view(entry >= 0 ? entry : Math.max(0, views.findIndex(radio => radio.checked)), true);
    new ResizeObserver(resize).observe(canvas);
    resize();
    return draw;
};
