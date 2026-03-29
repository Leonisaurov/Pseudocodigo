// Función para guardar el contenido del textarea en una cookie
function guardarTextoEnCookie() {
    var textarea = document.querySelector('.textarea');
    var texto = textarea.value;

    // Guardar el texto en una cookie con una duración de 1 día
    document.cookie = "miCookie=" + encodeURIComponent(texto) + "; expires=" + obtenerFechaExpiracion(10);
}

// Función para cargar el contenido de la cookie en el textarea
function cargarTextoDesdeCookie() {
    var cookie = obtenerCookie("miCookie");
    if (cookie) {
        var textarea = document.querySelector('.textarea');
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

window.onload = () => {
    cargarTextoDesdeCookie();
};
