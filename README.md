# ALVORADA — Simulador de Pesca 3D Ultra-Realista

Simulador de pesca 3D para navegador construído com **Three.js + WebGL2 + GLSL customizado + Web Audio API procedural**, projetado com orçamento de performance para 60 FPS em desktop e mobile e publicação contínua via **GitHub & Vercel**.

## Destaques Técnicos & Visuais

- **Água Física em GLSL Customizado** (`src/world/WaterSystem.ts`): ondas Gerstner multi-oitava, reflexo Schlick Fresnel, absorção Beer-Lambert por profundidade real, cáusticas subaquáticas animadas, espuma de margem e 16 slots de *ripples* interativos na GPU.
- **Ecossistema Serrano Vivo**: terreno erodido com *domain warping*, picos alpinos, píer de madeira PBR com lampião de latão e barco a remo acoplado às ondas, juncos e floresta de pinheiros instanciados na GPU com vento em vertex shader.
- **Clima Dinâmico & 4 Horários Contínuos**: Alvorada, Meio-Dia, Pôr do Sol e Noite interpolados sem corte, combinados com Limpo, Névoa, Chuva e Tempestade (relâmpagos em luz dedicada e trovões atrasados por distância).
- **Física de Pesca & 8 Espécies com IA Real**: vara de fibra de carbono com flexão parabólica Euler-Bernoulli, carretilha animada, linha catenária física, 5 tipos de isca, batalhas de tensão/freio (*drag*), saltos fora d'água e câmera subaquática (`C`).
- **Áudio Procedural 100% Web Audio API**: marola, vento, chuva, trovão, *whoosh* do arremesso, respingos proporcionais ao peso, canto do freio (*drag scream*) e filtro *low-pass* subaquático.
- **Visualizador 3D de Troféus, Diário & Loja**: inspecione cada captura em 3D girando o peixe, acompanhe recordes pessoais e melhore sua vara, carretilha e linha.

## Controles

| Ação | Desktop | Mobile |
| :--- | :--- | :--- |
| Arremessar / Recolher | Segurar **Clique Esquerdo** ou **Espaço** | Botão **Arremessar / Recolher** |
| Fisgar / Trabalhar Isca / Bombear | **Botão Direito**, **F** ou **Shift** | Botão **Fisgar / Toque** |
| Regular Freio (Drag) | **Scroll** ou **Q / E** | Botões **− / +** |
| Contra-puxada Lateral | **A / D** ou mover mouse | Automático / direção da vara |
| Trocar Isca | Teclas **1 – 5** | Barra inferior de iscas |
| Câmera Subaquática | Tecla **C** | Botão **Subaquática** |
| Diário & Loja | **Tab** ou **J** | Botão **Diário & Loja** |

## Desenvolvimento Local

```bash
npm install
npm run dev
```

Build de produção:

```bash
npm run build
npm run preview
```

## Skills Locais do Projeto

As 25 skills utilizadas neste projeto estão versionadas em escopo local em `.agents/skills/` e rastreadas em `skills-lock.json`.
