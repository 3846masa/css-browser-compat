# 制限事項

[English](./LIMITATIONS.md)

この linter は CSS 構文だけを解析します。DOM の状態、実行時のレイアウト、ブラウザ内部の挙動は見えません。
そのため `@mdn/browser-compat-data`（BCD）の一部のエントリは警告として報告できず、`accept` テストのみでカバーされています。
このファイルは、影響を受ける各機能の制限を記録します。

## ヒューリスティックな検出

構文だけでは判定できない以下の機能は、おおよその情報から検出します。

| 機能                                                                      | 検出方法                                                   | 制限                                                 |
| ------------------------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------- |
| `*.context_flex` / `*.flex_context` / `*.context_grid` / `*.grid_context` | 同じルール内の `display` 宣言                              | 祖先のレイアウト context は追跡しない                |
| `*.multicol_context`                                                      | 同じルール内の `column-count` / `column-width` / `columns` | 祖先の multicol コンテナは追跡しない                 |
| `*.paged_context`                                                         | 祖先の `@media print`                                      | ページメディアは `@media print` 経由でしか認識しない |
| `*.svg_elements` / `*.html_elements`                                      | セレクタ内のタグ名                                         | `#id` や `.class` セレクタでは要素種別が分からない   |
| `properties.hyphens.language_*`                                           | 同じセレクタ内の `:lang()` / `[lang]`                      | HTML から継承される言語は見えない                    |
| 言語依存の `text-transform`                                               | 同じセレクタ内の `:lang()` / `[lang]`                      | 上と同じ                                             |
| `properties.resize.block_level_support`                                   | セレクタのタグがブロックレベル要素                         | class だけのセレクタでは判定できない                 |
| `properties.caption-side.writing-mode_relative_values`                    | 同じルール内の `writing-mode`                              | 祖先の writing mode は追跡しない                     |
| `properties.transition-behavior.transitionable_*`                         | 同じルール内の `transition-property`                       | 他のルールや `transition` 一括指定は追跡しない       |
| `at-rules.media.nested-queries`                                           | パース中の `@media` のネスト深さ                           | 条件の意味的なネストは考慮しない                     |

## 既知の検出ギャップ

- `alternative_name` のサポートエントリは、実際に書かれた構文のサポートとはみなしません。例えば IE 6 は `word-wrap` をサポートしますが `overflow-wrap` はサポートしないため、`overflow-wrap` は引き続き報告されます。
- カスタムプロパティ（`--x: ...`）の値は、それを消費するプロパティが文法を決めるため解析しません。
- 値キーワードの型推論はヒューリスティックです。型名でもあるキーワード（例: `color`）は、プロパティが任意の識別子を受け付けると分かっている場合を除き、その型として報告されます。
- 互換データのないブラウザターゲット（例: `node`）は、未対応として報告せずスキップします。
- 対応付けのない browserslist ターゲット（`op_mini`、`ie_mob`、`kaios`、Safari `TP` など）は無視します。ターゲットが 1 つも残らない場合、`lint` は黙って成功せず例外を投げます。
- `≤X` のバージョン表記は、正確なバージョンが不明なためサポート済みとして扱います。
- 値キーワードは BCD のサポートエントリを 1 つしか持たず、レイアウト context 別のバージョンがありません。grid context 以外では、表に載っている値について `packages/core/src/flex_value_overrides.ts` の flex バージョンが BCD のバージョンを置き換えます（例: `align-items: stretch` は BCD では Chrome 57 ですが、flex では Chrome 29 から使えます）。表にない値は BCD のバージョンのままなので、grid 専用の値が flex で報告されたり、BCD が遅く記録している flex の値が報告されたりすることがあります。context を考慮しているのは `context_*` エントリだけです。
- ターゲットが機能を partial 実装しているだけの場合、`allow.partialImplementation` が有効でなければ BCD の notes 付きで「partially supported」と報告します。notes は partial な挙動を説明します。
- browserslist が同じブラウザの複数バージョンを選んだ場合、最も古いものだけを検査します。追加された機能には保守的ですが、新しいバージョンで削除された機能を見逃すことがあります。
- スタイルシート、セレクタ、値のネストが 256 段を超える場合は解析せずエラーにします。
- `@media` / `@supports` 以外の at-rule prelude 内のセレクタやメディア条件（`@scope`、`@import`、`@custom-media`、`@custom-selector` など）はまだ解析しません。`@supports selector()` のセレクタ引数も `@supports` の機能としてしか検査せず、セレクタとして走査しません。
- CSS-in-JS の object 記法（`lintCssObject`）は解析前に合成スタイルシートへシリアライズします。診断は生成された CSS へのオフセットで、数値は `px` に変換せず、ネストした object のキーはセレクタ（`&:hover`、`.child`、`@media ...`）として扱います。

## accept テストのみでカバーしている機能

全 253 件。`accept` テストは、その構文で警告が出ないことだけを検証します。

### すべての対象ブラウザでサポート済み。reject ケースが書けないもの。

- `at-rules.import`
- `properties.border-bottom-color`
- `properties.border-color`
- `properties.border-left-color`
- `properties.border-right-color`
- `properties.border-top-color`
- `properties.color`
- `properties.display`
- `properties.display.block`
- `properties.display.inline`
- `properties.display.none`
- `properties.empty-cells.hide`
- `properties.empty-cells.show`
- `properties.font-size`
- `properties.font-size.large`
- `properties.font-size.larger`
- `properties.font-size.medium`
- `properties.font-size.small`
- `properties.font-size.smaller`
- `properties.font-size.x-large`
- `properties.font-size.x-small`
- `properties.font-size.xx-large`
- `properties.font-size.xx-small`
- `properties.height`
- `properties.list-style`
- `properties.list-style-type`
- `properties.list-style-type.circle`
- `properties.list-style-type.decimal`
- `properties.list-style-type.disc`
- `properties.list-style-type.square`
- `properties.margin`
- `properties.margin-bottom`
- `properties.margin-left`
- `properties.margin-right`
- `properties.margin-top`
- `properties.table-layout.auto`
- `properties.table-layout.fixed`
- `properties.white-space.nowrap`
- `properties.width`
- `properties.z-index.negative_values`
- `selectors.active`
- `selectors.class`
- `selectors.descendant`
- `selectors.hover`
- `selectors.id`
- `selectors.list`
- `selectors.type`
- `selectors.visited`
- `types.color`
- `types.color.named-color`
- `types.color.rgb`
- `types.color.rgb_hexadecimal_notation`
- `types.color.system-color`
- `types.color.transparent`
- `types.dimension`
- `types.global_keywords`
- `types.integer`
- `types.length`
- `types.length-percentage`
- `types.length.em`
- `types.length.ex`
- `types.line-style`
- `types.line-width`
- `types.number`
- `types.percentage`
- `types.position`
- `types.string`
- `types.string.unicode_escaped_characters`

### 未検出: 構文と区別できない（accept テストのみ）。

- `at-rules.font-face.font-width`
- `at-rules.function.result`
- `at-rules.view-transition.types`
- `properties.content.alt_text.counters`
- `properties.content.content_replacement`
- `properties.display.list-item.multi-keyword_values`
- `properties.font-variant.css_fonts_shorthand`
- `properties.font.font-width_keyword_values`
- `selectors.backdrop.fullscreen`
- `selectors.backdrop.popover`
- `selectors.column`
- `selectors.column.nested_scroll-marker`
- `selectors.first`
- `selectors.indeterminate.checkbox`
- `selectors.indeterminate.progress`
- `selectors.indeterminate.radio`
- `selectors.marker.counter_support`
- `selectors.marker.quotes_support`
- `selectors.selection.text-decoration`
- `types.basic-shape.animation`
- `types.basic-shape.polygon.round`
- `types.basic-shape.shape`
- `types.color.hsla`
- `types.color.light-dark.image_value`
- `types.global_keywords.revert-layer`
- `types.global_keywords.revert-rule`
- `types.image.filter`
- `types.random.element-scoped`
- `types.random.property-index-scoped`
- `types.random.property-scoped`
- `types.transform-function.perspective.none`

### クエリ／条件グループの評価方法に依存。

- `at-rules.container.anchor_position_queries`
- `at-rules.container.anchor_position_queries.fallback`
- `at-rules.container.anchor_position_queries.fallback.any_value`
- `at-rules.container.container-query_optional`
- `at-rules.container.scroll-state_queries`
- `at-rules.container.scroll-state_queries.scrollable`
- `at-rules.container.scroll-state_queries.scrolled`
- `at-rules.container.scroll-state_queries.snapped`
- `at-rules.container.scroll-state_queries.stuck`
- `at-rules.container.style_queries_for_custom_properties.range_syntax`
- `at-rules.media.color-gamut.p3`
- `at-rules.media.color-gamut.rec2020`
- `at-rules.media.color-gamut.srgb`
- `at-rules.media.display-mode.browser`
- `at-rules.media.display-mode.fullscreen`
- `at-rules.media.display-mode.minimal-ui`
- `at-rules.media.display-mode.standalone`
- `at-rules.media.display-mode.window-controls-overlay`
- `at-rules.media.media_features`
- `at-rules.media.media_query_values`
- `at-rules.supports.at-rule`
- `at-rules.supports.named-feature`
- `at-rules.supports.named-feature.anchor-position-follows-transforms`
- `at-rules.supports.named-feature.single-axis-scroll-container`

### DOM の構造・状態やブラウザ内部に依存。CSS 構文からは判定できない。

- `at-rules.media.prefers-color-scheme.respects-inherited-scheme`
- `at-rules.media.prefers-color-scheme.respects-meta-color-scheme`
- `at-rules.page.page-margin-safety`
- `at-rules.view-transition.navigation`
- `properties.anchor-name.position_after_layout`
- `properties.appearance.base-select.list_box`
- `properties.appearance.base-select.multiple_dropdown`
- `properties.appearance.base-select.single_dropdown`
- `properties.container-name.name-only_queries`
- `properties.container-type.name-only_queries`
- `properties.container-type.weak_containment`
- `properties.container.name-only_queries`
- `properties.counter-reset.reset_does_not_affect_siblings`
- `properties.direction.vertical_slider_direction`
- `properties.display.contents.contents_unusual`
- `properties.display.list-item.legend-support`
- `properties.display.none.option_is_hidden`
- `properties.line-clamp.height-based_clamping`
- `properties.position-area.disables_auto_margins_and_insets`
- `properties.position.absolutely_positioned_flex_children`
- `properties.white-space.textarea_support`
- `properties.writing-mode.vertical_oriented_form_controls`
- `properties.writing-mode.vertical_oriented_table_cells`
- `selectors.view-transition-image-pair.inherits_animation_timing_properties`
- `selectors.view-transition-new.inherits_animation_timing_properties`
- `selectors.view-transition-old.inherits_animation_timing_properties`

### セレクタのマッチ規則や DOM の状態に依存。

- `selectors.active.top-layer_ancestor_matching_boundary`
- `selectors.after.nested_marker`
- `selectors.any-link.not_match_link`
- `selectors.backdrop.inherit_from_originating_element`
- `selectors.before.nested_marker`
- `selectors.first-child.no_parent_required`
- `selectors.focus-within.top-layer_ancestor_matching_boundary`
- `selectors.host.has_compound_selector`
- `selectors.hover.top-layer_ancestor_matching_boundary`
- `selectors.is.forgiving_selector_list`
- `selectors.last-child.no_parent_required`
- `selectors.link.not_match_link`
- `selectors.nesting.at-scope`
- `selectors.nth-child.no_parent_required`
- `selectors.nth-last-child.no_parent_required`
- `selectors.only-child.no_parent_required`
- `selectors.placeholder-shown.non_text_types`
- `selectors.scope.dom_api`
- `selectors.visited.not_match_link`
- `selectors.visited.privacy_measures`
- `selectors.where.forgiving_selector_list`

### ページメディアの context（@page）に依存。

- `at-rules.page.bottom-center`
- `at-rules.page.bottom-left`
- `at-rules.page.bottom-left-corner`
- `at-rules.page.bottom-right`
- `at-rules.page.bottom-right-corner`
- `at-rules.page.left-bottom`
- `at-rules.page.left-middle`
- `at-rules.page.left-top`
- `at-rules.page.right-bottom`
- `at-rules.page.right-middle`
- `at-rules.page.right-top`
- `at-rules.page.size.landscape`
- `at-rules.page.size.portrait`
- `at-rules.page.top-center`
- `at-rules.page.top-left`
- `at-rules.page.top-left-corner`
- `at-rules.page.top-right`
- `at-rules.page.top-right-corner`

### 祖先のレイアウト context に依存。同じルール内の宣言だけを追跡する。

- `properties.align-content.context_block`
- `properties.align-content.context_multicol`
- `properties.align-content.first_baseline`
- `properties.align-content.last_baseline`
- `properties.align-items.context_flex.end_in_flex`
- `properties.align-items.context_flex.start_in_flex`
- `properties.align-items.first_baseline`
- `properties.align-items.last_baseline`
- `properties.align-self.context_flex.stretch_in_flex`
- `properties.align-self.context_position_absolute`
- `properties.align-self.first_baseline`
- `properties.align-self.last_baseline`
- `properties.justify-items.context_block`
- `properties.justify-self.context_block`
- `properties.justify-self.context_position_absolute`
- `properties.margin-trim.context_multicol`
- `properties.place-self.context_position_absolute`
- `properties.text-box.context_block`
- `properties.text-box.context_inline`

### 色／数値関数の引数の解釈に依存。

- `types.calc.color_component`
- `types.calc.typed_division_produces_unitless_number`
- `types.color.alpha`
- `types.color.color-mix.requires_color_interpolation_method`
- `types.color.color-mix.variadic_color_arguments`
- `types.color.color.colorSpace_parameter_accepts_display-p3-linear_value`
- `types.color.color.mixed_type_parameters`
- `types.color.contrast-color`
- `types.color.from_currentcolor`
- `types.color.hsl.mixed_type_parameters`
- `types.color.hwb.mixed_type_parameters`
- `types.color.lab.mixed_type_parameters`
- `types.color.lch.mixed_type_parameters`
- `types.color.named-color.transparent`
- `types.color.oklab.mixed_type_parameters`
- `types.color.oklch.mixed_type_parameters`
- `types.color.rgb.mixed_type_parameters`
- `types.rem.mixed_type_parameters`

### 要素の種別に依存。セレクタがタグ名を持つ場合だけ検出。

- `properties.display.contents.focusable_elements`
- `properties.overflow-x.replaced_elements`
- `properties.overflow-y.replaced_elements`
- `properties.overflow.replaced_elements`
- `properties.position.position_sticky_table_elements`
- `properties.resize.iframe_elements`
- `properties.resize.replaced_elements`
- `properties.text-box-trim.inline_elements`
- `selectors.first-letter.svg_text_element`
- `selectors.first-line.svg_text_element`
- `selectors.fullscreen.all_elements`

### プロパティがアニメーション可能かは CSS 構文からは見えない。

- `properties.clip-path.is_animatable`
- `properties.content-visibility.is_animatable`
- `properties.display.is_animatable`
- `properties.flex-grow.less_than_zero_animate`
- `properties.font-palette.animation_computed`
- `properties.tab-size.is_animatable`
- `properties.transition.gradients_can_animate`
- `properties.width.is_animatable`
- `properties.zoom.is_animatable`
- `types.anchor-size.is_animatable`
- `types.anchor.is_animatable`

### 言語／ロケールに依存。同じセレクタ内の :lang()/[lang] がある場合だけ検出。

- `properties.font-variant.turkic_is`
- `selectors.first-letter.dutch_ij_digraph`

### 描画の挙動で、構文には現れないもの。

- `types.gradient.linear-gradient.premultiplied_gradients`
- `types.gradient.radial-gradient.premultiplied_gradients`

### 単独では切り出せない関数引数の組み合わせに依存。

- `types.angle-percentage`

### reject ケースのないその他の機能

- `types.position.keyword_value_syntax`
