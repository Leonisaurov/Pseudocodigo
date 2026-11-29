# Mediciones de rendimiento

Ejecuta desde la raíz del repositorio:

```sh
npm run bench:perf
npm run bench:browser
```

`bench:perf` genera programas en memoria con 1.000, 10.000 y 50.000 asignaciones. Mide las medianas del escáner, el parser y el diagnóstico completo; estima el crecimiento del heap de tokens y nodos del AST; y mide la ejecución del intérprete con operaciones aritméticas, expresiones largas y bloques anidados. Para una pasada corta, usa `node --expose-gc benchmarks/performance.js --quick` (1.000 y 10.000 asignaciones).

`bench:browser` inicia el servidor local de pruebas y ejecuta fuentes generadas de 1.000, 10.000 y 50.000 líneas en Chromium sin interfaz. Mide el recorrido completo del índice de autocompletado por el worker, el resaltado y un programa de 20.000 asignaciones ejecutado desde la interfaz, incluyendo el tiempo total y los fotogramas de animación observados. Al terminar cierra el navegador y el servidor.

## Medición capturada

Una pasada en el entorno de desarrollo (Node 24.22.3, V8 13.6.233 y Chromium 159 sin interfaz) produjo estas medianas:

| Carga | Tamaño | Resultado |
|---|---:|---:|
| Escaneo | 50.000 asignaciones / 300.009 tokens | 37,76 ms |
| Parseo | 50.000 asignaciones | 19,02 ms |
| Diagnóstico | 50.000 asignaciones | 49,17 ms |
| Crecimiento del heap de tokens | 50.000 asignaciones | 21,3 MiB |
| Crecimiento del heap del AST | 50.000 asignaciones | 9,9 MiB |
| Comparación A/B del escáner | 50.000 identificadores distintos, 21 pares de 3 escaneos | mediana pareada 12,1 % más rápida; medias: 22,71 ms actual / 24,75 ms base |
| Intérprete | 80.000 asignaciones aritméticas | 9,80 ms |
| Índice de autocompletado | 50.000 declaraciones repetidas | 15,10 ms ida y vuelta por el worker; queda un símbolo único |
| Ejecución desde el editor | 20.000 asignaciones | 255,40 ms total; 8 fotogramas de animación |

Son referencias, no garantías de rendimiento. La carga de la máquina, el navegador y el recolector de basura pueden cambiar bastante los resultados. Para comparar cambios, repite ambos comandos en el dispositivo objetivo, conserva la misma carga y compara varias pasadas. En fuentes mayores de 50.000 caracteres, el resaltado ya usa texto plano para limitar el trabajo del DOM; por eso los tiempos cercanos a cero significan que el resaltado enriquecido se omitió intencionalmente.

## Decisiones guiadas por las mediciones

- En un programa de una sola ejecución, el intérprete aritmético cuesta poco frente al parseo y al diagnóstico. Un JIT de programa completo tendría que recuperar primero el costo de compilación y validación para mejorar el tiempo hasta el primer resultado; se conserva el intérprete para depuración, entrada y efectos secundarios.
- El diagnóstico y el índice de autocompletado corren en un worker para que sus recorridos del texto no bloqueen la escritura ni el desplazamiento. Las declaraciones repetidas se eliminan antes de devolver el índice a la interfaz.
- El escáner extrae números e identificadores desde rangos de la fuente, en vez de concatenar carácter por carácter.
- La navegación del depurador y el tamaño del margen comparten un índice de líneas en caché; no vuelven a dividir todo el texto en cada paso o desplazamiento.
- Los documentos grandes omiten intencionalmente el resaltado enriquecido para acotar el trabajo del DOM.
