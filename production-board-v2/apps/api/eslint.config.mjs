// Lint de la API (hoja de ruta, fila 17). Solo reglas que encuentran errores de ejecución o código muerto: el estilo y el
// formato quedan fuera a propósito, para no reformatear 44 mil líneas mientras otras sesiones trabajan en paralelo.
import importPlugin from 'eslint-plugin-import';
import globals from 'globals';

const errores = {
	'constructor-super': 'error',
	'for-direction': 'error',
	'getter-return': 'error',
	'no-async-promise-executor': 'error',
	'no-class-assign': 'error',
	'no-compare-neg-zero': 'error',
	'no-cond-assign': 'error',
	'no-const-assign': 'error',
	'no-debugger': 'error',
	'no-dupe-args': 'error',
	'no-dupe-class-members': 'error',
	'no-dupe-else-if': 'error',
	'no-dupe-keys': 'error',
	'no-duplicate-case': 'error',
	'no-empty': ['error', { allowEmptyCatch: true }],
	'no-empty-pattern': 'error',
	'no-ex-assign': 'error',
	'no-func-assign': 'error',
	'no-import-assign': 'error',
	'no-invalid-regexp': 'error',
	'no-loss-of-precision': 'error',
	'no-new-native-nonconstructor': 'error',
	'no-obj-calls': 'error',
	'no-redeclare': 'error',
	'no-self-assign': 'error',
	'no-setter-return': 'error',
	'no-shadow-restricted-names': 'error',
	'no-sparse-arrays': 'error',
	'no-this-before-super': 'error',
	'no-undef': 'error',
	'no-unexpected-multiline': 'error',
	'no-unreachable': 'error',
	'no-unsafe-finally': 'error',
	'no-unsafe-negation': 'error',
	'no-unused-labels': 'error',
	'no-unused-vars': ['error', { args: 'none', ignoreRestSiblings: true, caughtErrors: 'none' }],
	'no-useless-backreference': 'error',
	'no-with': 'error',
	'require-yield': 'error',
	'use-isnan': 'error',
	'valid-typeof': 'error',
	'import/named': 'error',
	'import/no-unresolved': ['error', { commonjs: false }],
	'import/no-self-import': 'error',
	'import/export': 'error',
};

export default [
	{ ignores: ['node_modules/**'] },
	{
		files: ['**/*.js', '**/*.mjs'],
		plugins: { import: importPlugin },
		languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
		// Tope congelado en 0 (Tanda 1, 2026-11-19): todas las reglas son error, --max-warnings=0 y ningún comentario
		// eslint-disable puede apagarlas en un archivo. Subir el tope pide cambiar este archivo y el OK de David.
		linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'error' },
		settings: { 'import/resolver': { node: { extensions: ['.js', '.mjs'] } } },
		rules: errores,
	},
];
