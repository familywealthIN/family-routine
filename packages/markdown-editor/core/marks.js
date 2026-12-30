/** Text formatting, for anything that shows formatting buttons. */
const mark = (id, name, title, icon, shortcut) => ({
  id,
  title,
  icon,
  shortcut,
  isActive: editor => editor.isActive(name),
  toggle: editor => editor.chain().focus().toggleMark(name).run(),
  canToggle: editor => editor.can().toggleMark(name),
});

export const marks = [
  mark('bold', 'bold', 'Bold', 'format_bold', 'Mod-b'),
  mark('italic', 'italic', 'Italic', 'format_italic', 'Mod-i'),
  mark('underline', 'underline', 'Underline', 'format_underlined', 'Mod-u'),
  mark('strike', 'strike', 'Strikethrough', 'strikethrough_s', 'Mod-Shift-s'),
  mark('code', 'code', 'Code', 'code', 'Mod-e'),
  mark('highlight', 'highlight', 'Highlight', 'border_color', 'Mod-Shift-h'),
  mark('superscript', 'superscript', 'Superscript', 'superscript', 'Mod-.'),
  mark('subscript', 'subscript', 'Subscript', 'subscript', 'Mod-,'),
];
