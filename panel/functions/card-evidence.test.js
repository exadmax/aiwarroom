const {test}=require('node:test'),a=require('node:assert/strict'),{validated,MAX}=require('./card-evidence');
test('optional evidence validates exact UTF-8 bytes, names, type and size',()=>{
 const text=Buffer.from('Ação e revisão do Júlio.');
 const value={id:'01234567-1111-2222-3333-444455556666',name:'revisão.txt',type:'text/plain',base64:text.toString('base64')};
 a.equal(validated(value).name,'revisão.txt');a.deepEqual(validated(value).bytes,text);
 a.equal(validated({...value,type:'application/pdf'}),null);
 a.equal(validated({...value,name:'../review.txt'}),null);
 a.equal(validated({...value,name:'\ud800.txt'}),null);
 a.equal(validated({...value,base64:Buffer.alloc(MAX+1,65).toString('base64')}),null);
 a.equal(validated({...value,base64:Buffer.from([0xff]).toString('base64')}),null);
 a.equal(validated({...value,type:'text/html'}),null);
});
