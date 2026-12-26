// 建立介面元素的小工具。

export function element(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
}

export const iconButton = (icon, label, onclick, className = '') =>
    element('button', { type: 'button', className: `cstt-icon ${className}`, title: label, ariaLabel: label, onclick }, element('i', { className: `fa-solid ${icon}` }));
