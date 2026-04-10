// Función para guardar el contenido del textarea en una cookie
function guardarTextoEnCookie() {
    var textarea = document.querySelector('code-input');
    var texto = textarea.value;

    // Guardar el texto en una cookie con una duración de 1 día
    document.cookie = "miCookie=" + encodeURIComponent(texto) + "; expires=" + obtenerFechaExpiracion(10);
}

// Función para cargar el contenido de la cookie en el textarea
function cargarTextoDesdeCookie() {
    var cookie = obtenerCookie("miCookie");
    if (cookie) {
        var textarea = document.querySelector('code-input');
        textarea.value = decodeURIComponent(cookie);
    }
}

// Función para obtener la fecha de expiración de una cookie en días
function obtenerFechaExpiracion(dias) {
    var fecha = new Date();
    fecha.setDate(fecha.getDate() + dias);
    return fecha.toUTCString();
}

/**
 * Función para obtener el valor de una cookie por su nombre
 * @param {string} ?nombre - El nombre de la cookie.
 */
function obtenerCookie(nombre) {
    var cookies = document.cookie.split(';');
    for (var i = 0; i < cookies.length; i++) {
        var cookie = cookies[i].trim();
        if (cookie.indexOf(nombre + "=") === 0) {
            return cookie.substring(nombre.length + 1);
        }
    }
    return null;
}

codeInput.registerTemplate("syntax-highlighted",
    new codeInput.Template(
        function(result_element) {
            result_element.innerHTML = result_element.innerHTML.replace(
                /(Decir|Pedir|Numero|SI|IR|^.*:|"[^"]*"|\w+|=|-|\+|\*|\/)/g,
                ch => {
                    if (/^[a-zA-Z]*:$/.test(ch)) {
                        const ch_ = ch.substring(0, ch.length - 1);
                        return `<strong style='color: #ff1a1a;'>${ch_}</strong><strong style='color: #988f81;'>:</strong>`
                    }

                    let color = '#ffdb1a';
                    if (/^"[^"]*"$/.test(ch)) {
                        color = '#e2b23a'
                        // } else if (/ +/.test(ch)) {
                        //     return `<strong style='color: #33333333'>${ch.replaceAll(' ', '.')}</strong>`
                    } else {
                        switch (ch) {
                            case 'Decir': case 'Pedir': case 'Numero': case 'SI': case 'IR': color = '#337dff'; break;
                            case '+': case '-': case '/': case '*': case '=': color = '#988f81'; break;
                            case '\n': return '\n';
                        }
                    }
                    return `<strong style='color: ${color};'>${ch}</strong>`
                });
        },

        true, /* Optional - Is the `pre` element styled as well as the `code` element?
                           * Changing this to false uses the code element as the scrollable one rather
                           * than the pre element */

        true, /* Optional - This is used for editing code - setting this to true sets the `code`
                           * element's class to `language-<the code-input's lang attribute>` */

        false /* Optional - Setting this to true passes the `<code-input>` element as a second
                           * argument to the highlight function to be used for getting data- attribute values
                           * and using the DOM for the code-input */,

        [
            // You can add or remove plugins in this list from https://code-input-js.org/plugins.
            // All plugins used must be imported above.
            new codeInput.plugins.Indent(
                true,
                4,
                null,
                true
            )
        ]
    )
);

window.onload = () => {
    cargarTextoDesdeCookie();
};
