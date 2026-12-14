(function () {
  'use strict';

  if (!['https://bgm.tv', 'https://bangumi.tv', 'https://chii.in'].includes(location.origin)) return;
  var match = location.pathname.match(/^\/subject\/(\d+)\/?$/);
  if (!match) return;

  function request(url) {
    return fetch(url, {
      credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000)
    }).then(response => {
      if (response.status === 404) return response.json().then(body => ({ missing: body.detail }));
      if (!response.ok) throw new Error('request failed');
      return response.json();
    });
  }

  async function recommendations(id) {
    var base = `https://bgmhiway.asia/api/subject/${id}`;
    var data = await request(base + '/similar');
    // Only an absent FastAPI route warrants a legacy request. Never bypass a blocked entry.
    if (data.missing === 'Not Found') {
      data = await request(base);
      data.legacy = true;
    }
    return 'missing' in data ? { similar: [] } : data;
  }

  function init() {
    var overview = document.querySelector('#columnSubjectInHomeB');
    if (document.getElementById('bgmlikes-similar')) return true;
    if (!overview || !document.querySelector('#headerNeue2 .anime.focus, .chl.anime.focus')) return false;

    var style = document.createElement('style');
    style.textContent = `
      #bgmlikes-similar { box-sizing: border-box; clear: both; float: none; width: auto; max-width: 100%; min-width: 0; overflow: hidden; }
      #bgmlikes-similar .bgmlikes-heading { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      #bgmlikes-similar .bgmlikes-heading h2 { margin: 0; }
      #bgmlikes-similar .bgmlikes-toggle { border: 0; border-radius: 14px; padding: 3px 10px; font: inherit; font-size: 12px; line-height: 1.5; color: inherit; background: rgba(128,128,128,.18); cursor: pointer; }
      #bgmlikes-similar .bgmlikes-toggle:hover { background: rgba(128,128,128,.3); }
      #bgmlikes-similar .bgmlikes-toggle:focus-visible { outline: 2px solid #19a0d8; outline-offset: 2px; }
      #bgmlikes-similar .bgmlikes-content { margin-top: 12px; min-width: 0; container-type: inline-size; }
      #bgmlikes-similar .bgmlikes-content[hidden] { display: none !important; }
      #bgmlikes-similar .bgmlikes-grid { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 16px 12px; margin: 0; padding: 0; list-style: none; }
      #bgmlikes-similar .bgmlikes-card { min-width: 0; margin: 0; padding: 0; list-style: none; }
      #bgmlikes-similar .bgmlikes-cover { display: grid; place-items: center; width: 100%; aspect-ratio: 5/7; overflow: hidden; border-radius: 3px; background: rgba(128,128,128,.15); font-size: 12px; }
      #bgmlikes-similar .bgmlikes-cover img { display: block; width: 100%; height: 100%; object-fit: cover; }
      #bgmlikes-similar .bgmlikes-name { display: -webkit-box; overflow: hidden; -webkit-line-clamp: 2; -webkit-box-orient: vertical; margin-top: 5px; line-height: 1.4; min-height: 2.8em; overflow-wrap: anywhere; }
      #bgmlikes-similar .bgmlikes-rating { display: block; margin-top: 4px; font-size: 12px; line-height: 1.5; opacity: .85; overflow-wrap: anywhere; }
      #bgmlikes-similar .bgmlikes-more { display: block; margin: 12px auto 0; }
      #bgmlikes-similar .bgmlikes-card[hidden] { display: none; }
      @container (max-width: 530px) { #bgmlikes-similar .bgmlikes-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
      @container (max-width: 390px) { #bgmlikes-similar .bgmlikes-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
      @media (max-width: 480px) { #bgmlikes-similar .bgmlikes-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
    `;
    document.head.append(style);

    var section = document.createElement('section');
    section.id = 'bgmlikes-similar';
    section.className = 'subject_section clearit';
    var header = document.createElement('div');
    header.className = 'bgmlikes-heading';
    var heading = document.createElement('h2');
    heading.className = 'subtitle';
    heading.textContent = '相似动画';
    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'bgmlikes-toggle';
    toggle.textContent = '折叠';
    toggle.setAttribute('aria-expanded', 'true');
    toggle.setAttribute('aria-controls', 'bgmlikes-similar-content');
    var content = document.createElement('div');
    content.id = 'bgmlikes-similar-content';
    content.className = 'content_inner bgmlikes-content';
    var status = document.createElement('p');
    status.className = 'tip';
    status.setAttribute('role', 'status');
    content.append(status);
    header.append(heading, toggle);
    section.append(header, content);
    toggle.addEventListener('click', () => {
      content.hidden = !content.hidden;
      toggle.textContent = content.hidden ? '展开' : '折叠';
      toggle.setAttribute('aria-expanded', String(!content.hidden));
    });

    // Keep the character list, filters and “更多角色” link together.
    var cast = document.querySelector('#columnSubjectHomeB #browserItemList.crtList');
    var castSection = cast && cast.closest('.subject_section');
    (castSection || overview).after(section);

    function showError() {
      status.replaceChildren(document.createTextNode('相似动画加载失败。 '));
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'bgmlikes-toggle';
      retry.textContent = '重试';
      retry.addEventListener('click', event => { event.preventDefault(); load(); });
      status.append(retry);
      if (location.hostname !== 'bgm.tv') {
        var alternate = document.createElement('a');
        alternate.href = 'https://bgm.tv/subject/' + match[1];
        alternate.textContent = '在 bgm.tv 查看本条目';
        status.append(' ', alternate);
      }
    }

    function load() {
      status.textContent = '正在加载相似动画…';
      recommendations(match[1]).then(data => {
        if (!Array.isArray(data.similar)) throw new Error('invalid response');
        if (!data.similar.length) {
          status.textContent = '暂无相似动画。';
          return;
        }
        var list = document.createElement('ul');
        list.className = 'bgmlikes-grid';
        var seen = new Set([Number(match[1])]);
        for (var item of data.similar.slice(0, 10)) {
          var id = Number(item.subject_id);
          if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
          seen.add(id);
          var name = String(item.name || '未命名');
          var li = document.createElement('li');
          li.className = 'bgmlikes-card';
          li.hidden = list.children.length >= 5;
          var coverLink = document.createElement('a');
          coverLink.href = `/subject/${id}`;
          coverLink.className = 'bgmlikes-cover';
          coverLink.title = name;
          var image = document.createElement('img');
          image.referrerPolicy = 'no-referrer';
          if (!data.legacy || location.host === 'bgm.tv') image.crossOrigin = 'anonymous';
          image.onerror = function () { this.replaceWith('暂无封面'); };
          image.alt = '';
          image.loading = 'lazy';
          image.src = `https://bgmhiway.asia/img/${id}`;
          coverLink.append(image);
          var link = document.createElement('a');
          link.href = `/subject/${id}`;
          link.className = 'bgmlikes-name';
          link.title = name;
          link.textContent = name;
          li.append(coverLink, link);
          var rating = Number(item.rating);
          var details = [];
          if (Number.isFinite(rating) && rating > 0) details.push('★ ' + rating.toFixed(1));
          if (Array.isArray(item.reasons)) details.push(...item.reasons.slice(0, 2));
          if (details.length) {
            var label = document.createElement('span');
            label.className = 'bgmlikes-rating';
            label.textContent = details.join(' · ');
            li.append(label);
          }
          list.append(li);
        }
        if (!list.children.length) { status.textContent = '暂无相似动画。'; return; }
        status.remove();
        content.append(list);
        if (list.children.length > 5) {
          var more = document.createElement('button');
          more.type = 'button';
          more.className = 'bgmlikes-toggle bgmlikes-more';
          more.textContent = '查看更多';
          more.setAttribute('aria-expanded', 'false');
          more.addEventListener('click', () => {
            var expand = more.getAttribute('aria-expanded') === 'false';
            for (var card of Array.from(list.children).slice(5)) card.hidden = !expand;
            more.setAttribute('aria-expanded', String(expand));
            more.textContent = expand ? '收起更多' : '查看更多';
          });
          content.append(more);
        }
      }).catch(showError);
    }

    load();
    return true;
  }

  function startWhenReady() {
    if (init()) return;
    var root = document.body || document.documentElement;
    if (!root) {
      setTimeout(startWhenReady, 100);
      return;
    }
    var observer = new MutationObserver(() => {
      if (init()) observer.disconnect();
    });
    observer.observe(root, { childList: true, subtree: true });
    // Some Bangumi views finish rendering without another DOM mutation.
    setTimeout(() => { if (init()) observer.disconnect(); }, 1500);
    setTimeout(() => observer.disconnect(), 10000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startWhenReady, { once: true });
  } else {
    startWhenReady();
  }
})();
