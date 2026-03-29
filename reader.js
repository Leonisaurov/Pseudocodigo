const codeText = document.getElementById("code");
const execute = document.getElementById("execute");

execute.addEventListener("click", () => {
    guardarTextoEnCookie();

    let tokens = scanner(codeText.value);
    //alert(codeText.value)
    //console.log(tokens)

    let program = parser(tokens);

    console.log(interpreter(program));
});
