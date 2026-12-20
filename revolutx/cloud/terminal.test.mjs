import test from "node:test";
import assert from "node:assert/strict";
import {terminal,workspaceDiff,checkProject} from "../js/terminal.js";
import {detectProject,projectRequested} from "../js/project-intent.js";
import {parseFiles} from "../js/workspace.js";
import {labSample} from "../js/workspace.js";
const files=parseFiles(labSample);
test("Terminal do projeto mantém caminhos e alterações dentro do conjunto aberto",()=>{
  const edits=terminal('echo ">" > pasta/teste.txt',files).next;
  assert.equal(terminal("cat pasta/teste.txt",edits).text,">\n");
  const cwd=terminal("cd pasta",edits).cwd;
  const copy=terminal("cp teste.txt ../copia.txt",edits,cwd).next;
  const next=terminal("mv copia.txt inicio.md",copy).next;
  assert.equal(terminal("cd ..",next,cwd).cwd,"");
  assert.equal(workspaceDiff(next,files).length,2);
  assert(terminal("rm inicio.md",next).confirm);
  assert(terminal("echo novo > inicio.md",next).confirm);
  assert(!terminal("echo novo >> inicio.md",next).confirm);
  assert.match(terminal("diff",next,"",files).text,/inicio.md/);
  assert.match(terminal("grep area",next).text,/orla.py/);
  assert.match(terminal("deps",next).text,/módulo do projeto/);
  assert.equal(terminal("test",next).program.path,"test_orla.py");
  assert.equal(terminal('python -c "print(42)"',next).program.content,"print(42)");
  assert.equal(files.length,6);
  assert.equal(checkProject(files).notes.length,0);
});
test("Shell recusa caminhos externos, tipos inválidos e edições destrutivas sem confirmação",()=>{
 for(const command of [null, "cat ../a.txt","cd ../../","touch node_modules/x.js","touch secret.exe","rm ausente.md","echo oi > arquivo.txt > outro.txt","ls | head","echo oi\nls",'echo "sem fim',"touch pasta//test.md","cat /etc/passwd"])assert.throws(()=>terminal(command,files));
 assert.throws(()=>terminal('rm um.md',[{path:'um.md',content:'teste'}]));
 const bad=[{path:"index.html",content:"<html><body>Texto"}];
 const fix=terminal("fix",bad);
 assert(fix.confirm);assert.match(fix.next[0].content,/viewport/);assert.match(fix.next[0].content,/<\/html>$/);
 assert.equal(terminal("fix",fix.next).next,undefined);
});
test("Criação reconhece ferramentas no chat e mantém dúvidas e estudo comuns disponíveis",()=>{
 assert.equal(detectProject("Por favor, use o computador virtual e crie um site com vários arquivos"),"workspace");
 for(const q of ["Como faço um site?","Explique React","Me ensine a usar Python","Crie um quiz sobre Java","O que é um terminal?"])assert.equal(projectRequested(q,false),false,q);
 assert.equal(projectRequested("Crie um quiz como miniapp",false),true);
 assert.equal(projectRequested("Crie um quiz sobre Java",true),true);
});

import {requestSignal} from "../js/research.js";
test("WebView anterior conserva cancelamento e prazo de pesquisa sem AbortSignal.any ou timeout",async()=>{
  const {timeout,any}=AbortSignal;
  try {
    AbortSignal.any=undefined;
    const parent=new AbortController();
    const combined=requestSignal(1000,parent.signal);
    parent.abort();
    assert.equal(combined.aborted,true);
    assert.equal(requestSignal(1000,parent.signal),parent.signal);
    AbortSignal.timeout=undefined;
    const deadline=requestSignal(5,new AbortController().signal);
    const standalone=requestSignal(5);
    await new Promise(resolve=>setTimeout(resolve,25));
    assert.equal(deadline.reason.name,"TimeoutError");
    assert.equal(standalone.reason.name,"TimeoutError");
  } finally {
    AbortSignal.timeout=timeout;
    AbortSignal.any=any;
  }
});
