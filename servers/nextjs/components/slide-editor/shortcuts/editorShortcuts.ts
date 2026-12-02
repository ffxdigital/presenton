export type EditorShortcutKey =
  | "Mod"
  | "Shift"
  | "Alt"
  | "Click"
  | "Backspace"
  | "Delete"
  | "ArrowLeft"
  | "ArrowRight"
  | "ArrowUp"
  | "ArrowDown"
  | "C"
  | "G"
  | "J"
  | "K"
  | "V"
  | "Y"
  | "Z"
  | "?";

export type EditorShortcut = {
  id:
    | "multi-select"
    | "group"
    | "delete"
    | "copy"
    | "paste"
    | "undo"
    | "redo"
    | "bring-forward"
    | "bring-to-front"
    | "send-backward"
    | "send-to-back"
    | "previous-slide"
    | "next-slide"
    | "shortcut-help";
  label: string;
  description: string;
  chords: EditorShortcutKey[][];
};

export type EditorShortcutSection = {
  id: "selection" | "editing" | "arrange" | "navigation" | "help";
  title: string;
  description: string;
  shortcuts: EditorShortcut[];
};

const ARROW_KEY_LABELS: Partial<Record<EditorShortcutKey, string>> = {
  ArrowLeft: "←",
  ArrowRight: "→",
  ArrowUp: "↑",
  ArrowDown: "↓",
};

export const EDITOR_SHORTCUT_SECTIONS: EditorShortcutSection[] = [
  {
    id: "selection",
    title: "Seleção",
    description: "Selecione e organize objetos no slide ativo.",
    shortcuts: [
      {
        id: "multi-select",
        label: "Adicionar à seleção",
        description: "Segure Shift ao clicar para adicionar ou remover um objeto.",
        chords: [["Shift", "Click"]],
      },
      {
        id: "group",
        label: "Agrupar objetos",
        description: "Combine dois ou mais objetos selecionados em um grupo.",
        chords: [["Mod", "G"]],
      },
      {
        id: "delete",
        label: "Excluir seleção",
        description: "Remove do slide o objeto ou objetos selecionados.",
        chords: [["Backspace"], ["Delete"]],
      },
    ],
  },
  {
    id: "editing",
    title: "Edição",
    description: "Comandos de edição comuns para objetos do slide.",
    shortcuts: [
      {
        id: "undo",
        label: "Desfazer",
        description: "Desfaz a última alteração feita no slide ativo.",
        chords: [["Mod", "Z"]],
      },
      {
        id: "redo",
        label: "Refazer",
        description: "Restaura a alteração do slide desfeita mais recentemente.",
        chords: [["Mod", "Shift", "Z"], ["Mod", "Y"]],
      },
      {
        id: "copy",
        label: "Copiar seleção",
        description: "Copia o objeto ou objetos selecionados.",
        chords: [["Mod", "C"]],
      },
      {
        id: "paste",
        label: "Colar",
        description: "Cola os objetos copiados com um pequeno deslocamento de posição.",
        chords: [["Mod", "V"]],
      },
    ],
  },
  {
    id: "arrange",
    title: "Organizar",
    description: "Change the selected object’s layer position.",
    shortcuts: [
      {
        id: "bring-forward",
        label: "Avançar uma camada",
        description: "Move o objeto selecionado uma camada para frente.",
        chords: [["Alt", "K"]],
      },
      {
        id: "bring-to-front",
        label: "Trazer para frente",
        description: "Move o objeto selecionado para acima de todos os outros.",
        chords: [["Shift", "Alt", "K"]],
      },
      {
        id: "send-backward",
        label: "Recuar uma camada",
        description: "Move o objeto selecionado uma camada para trás.",
        chords: [["Alt", "J"]],
      },
      {
        id: "send-to-back",
        label: "Enviar para trás",
        description: "Move o objeto selecionado para trás de todos os outros.",
        chords: [["Shift", "Alt", "J"]],
      },
    ],
  },
  {
    id: "navigation",
    title: "Navegação entre slides",
    description: "Alterne entre slides sem sair da tela de edição.",
    shortcuts: [
      {
        id: "previous-slide",
        label: "Slide anterior",
        description: "Abre o slide anterior ao slide ativo.",
        chords: [["ArrowLeft"], ["ArrowUp"]],
      },
      {
        id: "next-slide",
        label: "Próximo slide",
        description: "Abre o slide seguinte ao slide ativo.",
        chords: [["ArrowRight"], ["ArrowDown"]],
      },
    ],
  },
  {
    id: "help",
    title: "Ajuda",
    description: "Volte rapidamente a esta referência.",
    shortcuts: [
      {
        id: "shortcut-help",
        label: "Atalhos de teclado",
        description: "Abre este guia de atalhos de teclado.",
        chords: [["?"]],
      },
    ],
  },
];

export function editorShortcutById(id: EditorShortcut["id"]) {
  return EDITOR_SHORTCUT_SECTIONS.flatMap(
    (section) => section.shortcuts,
  ).find((shortcut) => shortcut.id === id);
}

export function shortcutKeyLabel(
  key: EditorShortcutKey,
  applePlatform: boolean,
) {
  const arrowLabel = ARROW_KEY_LABELS[key];
  if (arrowLabel) return arrowLabel;

  if (!applePlatform) {
    if (key === "Mod") return "Ctrl";
    return key;
  }

  switch (key) {
    case "Mod":
      return "⌘";
    case "Shift":
      return "⇧";
    case "Alt":
      return "⌥";
    case "Backspace":
      return "⌫";
    default:
      return key;
  }
}
